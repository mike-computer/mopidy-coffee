// Pure geometry for the route: points in, SVG path strings out. No DOM and no state.
window.ROUTE = (function () {
  function n(v) { return Math.round(v * 10) / 10; }
  function dist(a, b) { return Math.hypot(b[0] - a[0], b[1] - a[1]); }

  function length(P) {
    var L = 0;
    for (var i = 1; i < P.length; i++) L += dist(P[i - 1], P[i]);
    return L;
  }

  // Point and heading (degrees) at distance s along a polyline.
  function at(P, s) {
    for (var i = 1; i < P.length; i++) {
      var d = dist(P[i - 1], P[i]);
      if (d > 0 && (s <= d || i === P.length - 1)) {
        var t = Math.max(0, Math.min(1, s / d)), a = P[i - 1], b = P[i];
        return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, dx: (b[0] - a[0]) / d, dy: (b[1] - a[1]) / d };
      }
      s -= d;
    }
    return { x: P[0][0], y: P[0][1], dx: 0, dy: 1 };
  }

  // The part of a polyline between fractions f and t.
  function slice(P, f, t) {
    var L = length(P), a = f * L, b = t * L, out = [], s = 0, p = at(P, a);
    out.push([p.x, p.y]);
    for (var i = 1; i < P.length - 1; i++) {
      s += dist(P[i - 1], P[i]);
      if (s > a + 0.01 && s < b - 0.01) out.push(P[i]);
    }
    p = at(P, b);
    out.push([p.x, p.y]);
    return out;
  }

  // Polyline to path, with softened corners.
  function path(P, r) {
    var d = "M" + n(P[0][0]) + " " + n(P[0][1]);
    for (var i = 1; i < P.length; i++) {
      var q = P[i];
      if (i === P.length - 1 || !r) { d += "L" + n(q[0]) + " " + n(q[1]); continue; }
      var a = P[i - 1], b = P[i + 1], da = dist(a, q), db = dist(q, b), k = Math.min(r, da / 2, db / 2);
      if (k < 0.5) { d += "L" + n(q[0]) + " " + n(q[1]); continue; }
      d += "L" + n(q[0] + (a[0] - q[0]) * k / da) + " " + n(q[1] + (a[1] - q[1]) * k / da) +
        "Q" + n(q[0]) + " " + n(q[1]) + " " + n(q[0] + (b[0] - q[0]) * k / db) + " " + n(q[1] + (b[1] - q[1]) * k / db);
    }
    return d;
  }

  // Track between two stations. The lane change is a 45-degree jog; a new row is a chamfered turn.
  function link(a, b, geo) {
    var A = [a.x, a.y], B = [b.x, b.y], m, k;
    if (geo.vertical) {
      m = (a.y + b.y) / 2;
      k = Math.min(Math.abs(b.x - a.x), Math.abs(b.y - a.y)) / 2 * Math.sign(b.y - a.y || 1);
      return [A, [a.x, m - k], [b.x, m + k], B];
    }
    if (a.row === b.row) {
      m = (a.x + b.x) / 2;
      k = Math.min(Math.abs(b.y - a.y), Math.abs(b.x - a.x)) / 2 * Math.sign(b.x - a.x || 1);
      return [A, [m - k, a.y], [m + k, b.y], B];
    }
    var right = Math.min(a.row, b.row) % 2 === 0, X = right ? geo.right : geo.left, s = right ? 1 : -1, v = Math.sign(b.y - a.y || 1);
    var c = Math.min(geo.chamfer, Math.abs(b.y - a.y) / 2);
    return [A, [X - s * c, a.y], [X, a.y + v * c], [X, b.y - v * c], [X - s * c, b.y], B];
  }

  // Two strands that keep swapping sides at 45 degrees: the "random" section.
  function braid(P, f, t, amp, side) {
    var L = length(P), flat = amp * 1.1, half = 2 * amp + flat, a = f * L, b = t * L, d = "";
    for (var s = a; ; s = Math.min(b, s + 2)) {
      var u = s % (2 * half), w = u % half, o = w < flat ? amp : amp - (w - flat);
      if (u >= half) o = -o;
      // Average the heading over a short window so the strands stay whole round corners.
      var e = Math.min(amp * 1.6, Math.max(0.5, Math.min(s, L - s))), q = at(P, s), p0 = at(P, s - e), p1 = at(P, s + e), h = Math.hypot(p1.x - p0.x, p1.y - p0.y) || 1;
      var p = { x: (q.x + p0.x + p1.x) / 3, y: (q.y + p0.y + p1.y) / 3, dx: (p1.x - p0.x) / h, dy: (p1.y - p0.y) / h };
      d += (d ? "L" : "M") + n(p.x - p.dy * o * side) + " " + n(p.y + p.dx * o * side);
      if (s >= b) break;
    }
    return d;
  }

  return { length: length, at: at, slice: slice, path: path, link: link, braid: braid };
})();
