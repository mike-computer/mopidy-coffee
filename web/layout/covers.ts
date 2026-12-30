/** Stands in for `api/covers` and `api/cover/<id>`, with pictures of one colour. */
import { crc32, deflateSync } from "node:zlib";

import type { Page } from "@playwright/test";

export type Rgb = [number, number, number];

export type Picture = {
  width: number;
  height: number;
  colour: Rgb;
  /** The colour of the top and the bottom eighth, if they differ. */
  bars?: Rgb;
};

/** A PNG file: its header, its rows without filters, and its end. */
function png({ width, height, colour, bars }: Picture): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const check = Buffer.alloc(4);
    check.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, check]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2], 8); // 8 bits, RGB.
  const row = (rgb: Rgb) =>
    Buffer.from([0, ...Array.from({ length: width }, () => rgb).flat()]);
  const [plain, bar] = [row(colour), row(bars ?? colour)];
  const rows = Array.from({ length: height }, (_, y) =>
    y < height / 8 || y >= (height * 7) / 8 ? bar : plain,
  );
  return Buffer.concat([
    Buffer.from("\x89PNG\r\n\x1a\n", "latin1"),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.concat(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/**
 * Answer both requests, after `installPlayer`. `pictureOf` gives the cover of an
 * address: null for none, "broken" for a file that is no image. Nothing is
 * answered before `gate` is done.
 */
export async function installCovers(
  page: Page,
  pictureOf: (uri: string) => Picture | "broken" | null,
  gate: Promise<void> = Promise.resolve(),
): Promise<{ asked: string[] }> {
  const asked: string[] = [];
  await page.route("**/api/covers", async (route) => {
    const { uris } = route.request().postDataJSON() as { uris: string[] };
    asked.push(...uris);
    await gate;
    const covers = Object.fromEntries(
      uris.map((uri) => [
        uri,
        pictureOf(uri) && Buffer.from(uri).toString("hex"),
      ]),
    );
    await route.fulfill({ json: { covers } });
  });
  await page.route("**/api/cover/*", async (route) => {
    const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
    const picture = pictureOf(Buffer.from(id, "hex").toString());
    await route.fulfill(
      picture && picture !== "broken"
        ? { contentType: "image/png", body: png(picture) }
        : { contentType: "image/png", body: "no image" },
    );
  });
  return { asked };
}
