// Eight sleeves, one idea each. Drawn on a 600 x 600 board. Every sleeve carries its
// name along the top edge, because that strip is what you read when it stands in a crate.
(() => {
  const P = Math.PI * 2;
  const polar = (cx, cy, r, turn) => [cx + r * Math.cos(turn * P), cy + r * Math.sin(turn * P)].map((n) => n.toFixed(1));
  const times = (n, fn) => Array.from({ length: n }, (_, i) => fn(i)).join("");
  const head = (left, right, fill, style = "") =>
    `<g fill="${fill}" font-size="27" font-weight="700" letter-spacing="-.5" style="${style}"><text x="24" y="38">${left}</text><text x="576" y="38" text-anchor="end">${right}</text></g>`;

  // Kitchen Radio: the speaker is a cup of coffee seen from above, the aerial is a spoon.
  const kitchen = () => `
    <rect width="600" height="600" fill="#ff9ec3"/>
    <path d="M452 190 531 104" stroke="#5c0a1e" stroke-width="13"/>
    <ellipse cx="545" cy="89" rx="23" ry="34" transform="rotate(43 545 89)" fill="#5c0a1e"/>
    <rect x="36" y="172" width="528" height="356" fill="#d3132f"/>
    <circle cx="214" cy="350" r="152" fill="#fff0f5"/>
    <path d="M282 282 322 242" stroke="#ff9ec3" stroke-width="32" stroke-linecap="round"/>
    <circle cx="214" cy="350" r="113" fill="#ff9ec3"/>
    <circle cx="214" cy="350" r="96" fill="#5c0a1e"/>
    <g fill="none" stroke="#8d2138" stroke-width="7"><circle cx="214" cy="350" r="76"/><circle cx="214" cy="350" r="54"/><circle cx="214" cy="350" r="32"/></g>
    <circle cx="214" cy="350" r="13" fill="#ff9ec3"/>
    <rect x="394" y="208" width="142" height="78" fill="#fff0f5"/>
    ${times(11, (i) => `<rect x="${405 + i * 11.6}" y="${i % 5 ? 256 : 242}" width="3" height="${i % 5 ? 18 : 32}" fill="#5c0a1e"/>`)}
    <rect x="482" y="208" width="6" height="78" fill="#d3132f"/>
    ${[[430, 356, 0.62], [502, 356, 0.8], [430, 430, 0.75], [502, 430, 0.95]].map(([x, y, t]) => {
      const [a, b] = polar(x, y, 27, t);
      return `<circle cx="${x}" cy="${y}" r="28" fill="#5c0a1e"/><path d="M${x} ${y}L${a} ${b}" stroke="#ff9ec3" stroke-width="6"/>`;
    }).join("")}
    <rect y="528" width="600" height="72" fill="#fff0f5"/>
    ${times(17, (i) => `<rect x="${i * 72}" y="528" width="36" height="72" fill="#d3132f" opacity=".5"/>`)}
    <rect y="564" width="600" height="36" fill="#d3132f" opacity=".5"/>
    ${head("Odette Marlowe", "Kitchen Radio", "#5c0a1e")}`;

  // Timetable: a railway graph. Time runs across, stops run down, every line is a service.
  const timetable = () => {
    const stops = [96, 168, 206, 292, 372, 412, 506, 600];
    const run = (x, up, pace) => {
      const ys = up ? [...stops].reverse() : stops;
      let d = `M${x} ${ys[0]}`;
      ys.slice(1).forEach((y, i) => { x += Math.abs(y - ys[i]) * pace; d += `L${x.toFixed(0)} ${y}h12`; x += 12; });
      return d;
    };
    return `<rect width="600" height="600" fill="#0c4a3b"/>
    ${times(13, (i) => `<rect x="${i * 50 - 1}" y="96" width="${i % 3 ? 1 : 3}" height="504" fill="#2c7560"/>`)}
    ${stops.map((y) => `<rect y="${y - 1}" width="600" height="2" fill="#2c7560"/>`).join("")}
    <g fill="none" stroke-width="7" stroke="#62a78f">${[-420, -300, -210, -60, 60, 220, 330, 480].map((x) => `<path d="${run(x, true, 0.62)}"/>`).join("")}</g>
    <g fill="none" stroke-width="9" stroke="#f4c6e6">${[-460, -330, -250, -110, 150, 260, 420, 520].map((x) => `<path d="${run(x, false, 0.7)}"/>`).join("")}</g>
    <path d="${run(-30, false, 0.95)}" fill="none" stroke="#ff6a3d" stroke-width="26"/>
    ${head("Timetable", "The Quiet Engines", "#f4c6e6")}`;
  };

  // Ground Floor: nine empty storeys, and one passenger at the bottom.
  const ground = () => `
    <rect width="600" height="600" fill="#ffd02b"/>
    <rect x="428" y="60" width="4" height="372" fill="#15152b"/>
    <g fill="#15152b" font-size="24" font-weight="600">${times(9, (i) => `<text x="404" y="${98 + i * 40}" text-anchor="end">${9 - i}</text><rect x="414" y="${89 + i * 40}" width="14" height="3"/>`)}</g>
    <path d="M392 572 318 600H542L468 572Z" fill="#fff3c4"/>
    <rect x="350" y="430" width="160" height="142" fill="#1d3fd1"/>
    <rect x="392" y="452" width="76" height="120" fill="#fff3c4"/>
    <circle cx="430" cy="487" r="11" fill="#15152b"/><path d="M416 503h28v36h-5v33h-18v-33h-5z" fill="#15152b"/>
    <rect y="572" width="350" height="5" fill="#15152b"/><rect x="510" y="572" width="90" height="5" fill="#15152b"/>
    <text x="16" y="560" font-size="300" font-weight="900" fill="#1d3fd1" style="font-stretch:125%">G</text>
    ${head("Pilot Ines", "Ground Floor", "#15152b", "font-stretch:125%")}`;

  // Phố Không Ngủ, "the street that does not sleep": every window is an open eye.
  const street = () => {
    const eye = (x, y, w, dx, dy, iris) => {
      const h = w * 0.36, cx = x + w / 2;
      return `<path d="M${x} ${y}Q${cx} ${y - h * 2} ${x + w} ${y}Q${cx} ${y + h * 2} ${x} ${y}Z" fill="#fff"/><circle cx="${cx + dx}" cy="${y + dy}" r="${h * 0.72}" fill="${iris}"/><circle cx="${cx + dx}" cy="${y + dy}" r="${h * 0.34}" fill="#140b45"/>`;
    };
    const house = (x, w, top, wall, awn, eyes) => `
      <rect x="${x}" y="${top}" width="${w}" height="${600 - top}" fill="${wall}"/>
      ${times(Math.round(w / 12), (i) => `<rect x="${x + (i * w) / Math.round(w / 12)}" y="${top}" width="${w / Math.round(w / 12) / 2}" height="24" fill="${awn}"/>`)}
      ${eyes.map(([y, dx, dy]) => `<rect x="${x + 12}" y="${y - 36}" width="${w - 24}" height="72" fill="#140b45"/>${eye(x + 19, y, w - 38, dx, dy, awn)}`).join("")}`;
    return `<rect width="600" height="600" fill="#2a1c82"/>
    <circle cx="96" cy="128" r="38" fill="#ffd84a"/>
    ${house(0, 118, 236, "#ff5c93", "#ffd84a", [[318, 14, 0], [414, 10, 5], [510, -8, 3]])}
    ${house(118, 96, 148, "#ffd84a", "#ff5c93", [[226, 9, -4], [322, -8, 0], [418, 9, 3], [514, 0, 5]])}
    ${house(214, 142, 292, "#4fc9e6", "#ff7a3d", [[384, -20, 0], [490, 18, 4]])}
    ${house(356, 104, 102, "#ff7a3d", "#4fc9e6", [[180, -10, 5], [276, 0, 5], [372, -11, 0], [468, 10, 4]])}
    ${house(460, 140, 206, "#ff5c93", "#ffd84a", [[298, -20, 4], [404, -18, 0], [510, 14, 5]])}
    <g fill="#140b45"><rect x="22" y="566" width="74" height="34"/><rect x="134" y="566" width="64" height="34"/><rect x="232" y="546" width="106" height="54"/><rect x="374" y="524" width="68" height="76"/><rect x="478" y="566" width="104" height="34"/></g>
    <path d="M0 196Q180 252 356 160T600 132M0 212Q180 272 356 178T600 146" fill="none" stroke="#140b45" stroke-width="4"/>
    ${head("Trạm Hiên", "Phố Không Ngủ", "#ffd84a", "font-stretch:75%;font-size:32px;font-weight:800")}`;
  };

  // Low Season: a row of closed parasols on an empty beach. One has given up.
  const season = () => {
    const shut = `<path d="M0 0V250" stroke="#12304a" stroke-width="7"/><path d="M0-34C24 40 27 110 18 176H-18C-27 110-24 40 0-34Z" fill="#fff"/><path d="M0-34C6 40 8 110 6 176H-6C-8 110-6 40 0-34ZM0-34C24 40 27 110 18 176H12C18 110 16 40 0-34ZM0-34C-24 40-27 110-18 176H-12C-18 110-16 40 0-34Z" fill="#f0553a"/><rect x="-24" y="116" width="48" height="11" fill="#12304a"/><circle cy="-38" r="7" fill="#12304a"/>`;
    return `<rect width="600" height="600" fill="#bcd3db"/>
    <rect y="296" width="600" height="58" fill="#12304a"/><rect y="354" width="600" height="10" fill="#fff"/><rect y="364" width="600" height="236" fill="#e2d3a8"/>
    <g fill="#c6b281">${[70, 162, 254, 438, 530].map((x) => `<path d="M${x - 4} 500h8l86 64h-26z"/>`).join("")}<path d="M296 548h178l20 12H310z"/></g>
    ${[70, 162, 254, 438, 530].map((x) => `<g transform="translate(${x} 252)">${shut}</g>`).join("")}
    <g transform="translate(490 540) rotate(-90) scale(.8)"><g transform="translate(0 -210)">${shut}</g></g>
    ${head("Halden Row", "Low Season", "#12304a")}`;
  };

  // Long Titles: a finch whose tail is long enough to carry one.
  const long = () => {
    const tail = "M136 168H470a56 56 0 0 1 0 112H130a56 56 0 0 0 0 112H470a56 56 0 0 1 0 112H-60";
    return `<rect width="600" height="600" fill="#dad4ee"/>
    <path d="${tail}" fill="none" stroke="#f24b2b" stroke-width="84"/>
    <path id="lt-tail" d="M214 181H470a43 43 0 0 1 0 86H130a69 69 0 0 0 0 138H470a43 43 0 0 1 0 86H-60" fill="none"/>
    <text font-size="50" font-weight="800" fill="#1b1430" letter-spacing="-1" style="font-stretch:75%"><textPath href="#lt-tail">Long Titles and longer titles and titles so <tspan letter-spacing="9">long that</tspan> they have to turn round and come back and then go on for a while</textPath></text>
    <circle cx="124" cy="154" r="60" fill="#f24b2b"/>
    <path d="M70 130 20 156 72 172Z" fill="#1b1430"/><circle cx="104" cy="138" r="10" fill="#1b1430"/><circle cx="107" cy="135" r="3.5" fill="#fff"/>
    <path d="M132 160H212A44 40 0 0 1 132 160Z" fill="#1b1430"/>
    ${head("Marrow &amp; Finch", "Long Titles", "#1b1430", "font-stretch:75%")}`;
  };

  // Fruit Stand: a market stall as nine flat tiles, cropped close.
  const fruit = () => {
    const wedges = (cx, cy, r, n, fill) => times(n, (i) => {
      const [a, b] = polar(cx, cy, r, (i + 0.09) / n), [c, d] = polar(cx, cy, r, (i + 0.91) / n), [e, f] = polar(cx, cy, r * 0.12, (i + 0.5) / n);
      return `<path d="M${e} ${f}L${a} ${b}A${r} ${r} 0 0 1 ${c} ${d}Z" fill="${fill}"/>`;
    });
    const citrus = (x, y, r, rim, flesh, n = 10) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${rim}"/><circle cx="${x}" cy="${y}" r="${r * 0.89}" fill="#fff4e2"/>${wedges(x, y, r * 0.82, n, flesh)}`;
    const seeds = (cx, cy, r, n, len, from = 0, to = 1) => times(n, (i) => {
      const t = from + ((to - from) * (i + 0.5)) / n, [a, b] = polar(cx, cy, r, t);
      return `<ellipse cx="${a}" cy="${b}" rx="${len}" ry="${len * 0.45}" transform="rotate(${(t * 360).toFixed(0)} ${a} ${b})" fill="#2b1205"/>`;
    });
    const tile = (c, r, bg, art) => `<svg x="${c * 200}" y="${60 + r * 180}" width="200" height="180" viewBox="0 0 200 180"><rect width="200" height="180" fill="${bg}"/>${art}</svg>`;
    return `<rect width="600" height="600" fill="#ff7a1f"/>
    ${tile(0, 0, "#0f5b3a", citrus(100, 90, 76, "#ff7a1f", "#ff7a1f"))}
    ${tile(1, 0, "#ffb9ce", `<circle cx="100" cy="0" r="160" fill="#0f5b3a"/><circle cx="100" cy="0" r="142" fill="#fff4e2"/><circle cx="100" cy="0" r="130" fill="#f03a4b"/>${seeds(100, 0, 96, 6, 9, 0.02, 0.48)}${seeds(100, 0, 56, 3, 9, 0.06, 0.44)}`)}
    ${tile(2, 0, "#ff7a1f", `<circle cx="100" cy="100" r="66" fill="#6a1f58"/><path d="M100 34c0-14 6-24 18-30" stroke="#0f5b3a" stroke-width="8" fill="none"/><path d="M58 100a42 42 0 0 1 30-40" stroke="#ffb9ce" stroke-width="9" fill="none"/>`)}
    ${tile(0, 1, "#ffd24a", `<circle cx="0" cy="180" r="158" fill="#7a4a21"/><circle cx="0" cy="180" r="146" fill="#7fb83a"/><circle cx="0" cy="180" r="52" fill="#fff4e2"/>${seeds(0, 180, 76, 7, 10, 0.75, 1)}`)}
    ${tile(1, 1, "#ff7a1f", `<circle cx="100" cy="98" r="72" fill="#ffa24d"/><path d="M100 30C112 4 146 2 160 12 152 34 124 42 100 30Z" fill="#0f5b3a"/><ellipse cx="126" cy="112" rx="25" ry="19" fill="#fff4e2"/><text x="126" y="119" text-anchor="middle" font-size="19" font-weight="800" fill="#0f5b3a">Suki</text>`)}
    ${tile(2, 1, "#0f5b3a", citrus(200, 90, 150, "#c6d94a", "#c6d94a", 12))}
    ${tile(0, 2, "#ff7a1f", `<g stroke="#0f5b3a" stroke-width="7" fill="none"><path d="M62 118C66 70 92 34 132 14M140 126C142 80 138 44 132 14"/></g><circle cx="60" cy="126" r="37" fill="#c8102e"/><circle cx="142" cy="132" r="37" fill="#c8102e"/><path d="M42 122a20 20 0 0 1 14-16M124 128a20 20 0 0 1 14-16" stroke="#ffb9ce" stroke-width="6" fill="none"/>`)}
    ${tile(1, 2, "#0f5b3a", citrus(100, 180, 150, "#ffb14a", "#f0527a", 12))}
    ${tile(2, 2, "#ffb9ce", `<circle cx="100" cy="90" r="74" fill="#6a1f58"/><circle cx="100" cy="90" r="64" fill="#ffc24a"/><path d="M100 52c22 14 24 58 0 78-24-20-22-64 0-78Z" fill="#7a2f1c"/>`)}
    ${head("Suki Dram", "Fruit Stand", "#2b1205", "font-stretch:125%;font-size:25px")}`;
  };

  // Small Hours: a clock with only the hours nobody should see, lit by a thin moon.
  const hours = () => `
    <rect width="600" height="600" fill="#8d95f5"/>
    <circle cx="300" cy="328" r="250" fill="#ffe9c9"/><circle cx="328" cy="320" r="232" fill="#140c3f"/>
    <g fill="#ffe9c9" font-size="30" font-weight="500" text-anchor="middle">${[1, 2, 3, 4, 5].map((h) => { const [x, y] = polar(328, 320, 196, h / 12 - 0.25); return `<text x="${x}" y="${+y + 10}">${h}</text>`; }).join("")}</g>
    <path d="M328 320 431 341" stroke="#ff8f5a" stroke-width="12"/><path d="M328 320 408 181" stroke="#ffe9c9" stroke-width="5"/><circle cx="328" cy="320" r="11" fill="#ff8f5a"/>
    ${head("Odette Marlowe", "Small Hours", "#140c3f", "font-weight:500")}`;

  // ground/ink colour the room, panel/onPanel the list beside it, pop marks what is playing.
  // `type` sets how the title is laid out: width and weight of the face, and its alignment.
  window.SLEEVES = {
    "Kitchen Radio": { art: kitchen, ground: "#ff9ec3", ink: "#5c0a1e", panel: "#c4122f", onPanel: "#ffeaf1", type: { wdth: 88, wght: 800, align: "left" } },
    "Timetable": { art: timetable, ground: "#0c4a3b", ink: "#f4c6e6", panel: "#f4c6e6", onPanel: "#0b3b2f", type: { wdth: 75, wght: 700, align: "right" } },
    "Ground Floor": { art: ground, ground: "#ffd02b", ink: "#15152b", panel: "#1d3fd1", onPanel: "#fff3c4", type: { wdth: 125, wght: 850, align: "left" } },
    "Phố Không Ngủ": { art: street, ground: "#2a1c82", ink: "#ffd84a", panel: "#ff5c93", onPanel: "#1c0f55", type: { wdth: 75, wght: 850, align: "center" } },
    "Low Season": { art: season, ground: "#bcd3db", ink: "#12304a", panel: "#12304a", onPanel: "#dcebf0", type: { wdth: 110, wght: 600, align: "left" } },
    "Long Titles": { art: long, ground: "#dad4ee", ink: "#1b1430", panel: "#1b1430", onPanel: "#e9e4f8", type: { wdth: 75, wght: 700, align: "left" } },
    "Fruit Stand": { art: fruit, ground: "#ff7a1f", ink: "#2b1205", panel: "#0f5b3a", onPanel: "#ffeeda", type: { wdth: 120, wght: 800, align: "center" } },
    "Small Hours": { art: hours, ground: "#8d95f5", ink: "#140c3f", panel: "#140c3f", onPanel: "#dfe1ff", type: { wdth: 95, wght: 500, align: "right" } }
  };
})();
