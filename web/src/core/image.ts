/** A cover as the page keeps it: small, square, and ready to show. */

export type Cover = {
  /** An object URL of the picture. */
  url: string;
  /** 32 x 32 px of it as RGBA, for its colours. */
  pixels: Uint8ClampedArray;
};

/** The largest place is 180 px at two dots per px. */
const SIZE = 360;
const SAMPLE = 32;
/** Darker than this in all of r, g and b is a black bar. */
const BLACK = 32;

type Area = { x: number; y: number; width: number; height: number };

/** Rejects for a file that the browser cannot read. */
export async function prepare(file: Blob): Promise<Cover> {
  const image = await createImageBitmap(file);
  try {
    const area = withoutBars(image);
    const side = Math.min(area.width, area.height);
    const square = {
      x: area.x + (area.width - side) / 2,
      y: area.y + (area.height - side) / 2,
      width: side,
      height: side,
    };
    // Kept small: 30 scans of 3000 px would take 1 GB.
    const size = Math.min(SIZE, side);
    const picture = draw(image, square, size, size).canvas;
    const sample = draw(image, square, SAMPLE, SAMPLE);
    const { data: pixels } = sample.getImageData(0, 0, SAMPLE, SAMPLE);
    return { url: URL.createObjectURL(await toJpeg(picture)), pixels };
  } finally {
    image.close();
  }
}

/** Part of the image on a canvas of its own, on white. */
function draw(
  image: ImageBitmap,
  { x, y, width, height }: Area,
  toWidth: number,
  toHeight: number,
): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = toWidth;
  canvas.height = toHeight;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("no canvas");
  context.imageSmoothingQuality = "high";
  context.fillStyle = "white";
  context.fillRect(0, 0, toWidth, toHeight);
  context.drawImage(image, x, y, width, height, 0, 0, toWidth, toHeight);
  return context;
}

/** An image of 4:3 with black bars above and below is one of 16:9. */
function withoutBars(image: ImageBitmap): Area {
  const { width, height } = image;
  const whole = { x: 0, y: 0, width, height };
  if (Math.abs(width / height - 4 / 3) >= 0.01) return whole;
  const eighth = height / 8;
  const isBlack = (y: number) => {
    const area = { x: 0, y, width, height: eighth };
    const { data } = draw(image, area, SAMPLE, 4).getImageData(0, 0, SAMPLE, 4);
    return data.every((value, index) => index % 4 === 3 || value < BLACK);
  };
  if (!isBlack(0) || !isBlack(height - eighth)) return whole;
  return { x: 0, y: eighth, width, height: height - 2 * eighth };
}

function toJpeg(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error("no picture"));
      },
      "image/jpeg",
      0.9,
    );
  });
}
