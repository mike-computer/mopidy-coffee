// Album covers drawn as flat signage pictograms on a 96 x 96 grid, 45-degree geometry.
// Their grounds use a second palette so they never read as one of the line colours.
window.COVERS = (function () {
  var K = "#12151D", W = "#FFFFFF", Y = "#FFD21F", SKY = "#9BD8FF", PINK = "#FFB8CC", LILAC = "#C9BCFF", LIME = "#D3EE5B", PLUM = "#4B1F5C", NIGHT = "#232B73";
  var art = {
    // A table radio: dial, speaker, aerial.
    "Kitchen Radio": [Y,
      '<path d="M26 34 52 8" stroke="' + K + '" stroke-width="6"/><path d="M10 34h76v46H10z" fill="' + K + '"/>' +
      '<circle cx="32" cy="57" r="14" fill="' + W + '"/><circle cx="32" cy="57" r="5" fill="' + K + '"/>' +
      '<path d="M54 47h24M54 57h24" stroke="' + W + '" stroke-width="5"/><path d="M71 42v10" stroke="' + Y + '" stroke-width="5"/><path d="M54 68h12" stroke="' + Y + '" stroke-width="6"/>'],
    // A low sun behind two waves.
    "Low Season": [SKY,
      '<path d="M20 56a28 28 0 0 1 56 0z" fill="' + W + '"/><path d="M0 56h96v40H0z" fill="' + K + '"/>' +
      '<path d="M0 74l12-8 12 8 12-8 12 8 12-8 12 8 12-8 12 8M0 90l12-8 12 8 12-8 12 8 12-8 12 8 12-8 12 8" fill="none" stroke="' + SKY + '" stroke-width="5"/>'],
    // Tube houses with the lights still on.
    "Phố Không Ngủ": [NIGHT,
      '<circle cx="72" cy="22" r="11" fill="' + W + '"/><path d="M8 96V46l12-12 12 12v50zM36 96V28h22v68zM62 96V54l13-13 13 13v42z" fill="' + PINK + '"/>' +
      '<path d="M15 54h10v10H15zM15 74h10v10H15zM42 36h10v10H42zM42 74h10v10H42zM70 60h10v10H70z" fill="' + NIGHT + '"/><path d="M42 55h10v10H42zM70 78h10v10H70z" fill="' + Y + '"/>'],
    // A station clock.
    "Timetable": [K,
      '<path d="M43 0h10v16H43z" fill="' + W + '"/><circle cx="48" cy="52" r="35" fill="' + W + '"/><path d="M48 23v7M48 74v7M19 52h7M70 52h7" stroke="' + K + '" stroke-width="5"/>' +
      '<path d="M48 54V33" stroke="' + K + '" stroke-width="7"/><path d="M46 50l17 17" stroke="' + K + '" stroke-width="7"/>'],
    // Lift doors, one arrow up and one down.
    "Ground Floor": [LILAC,
      '<path d="M16 26h30v70H16zM50 26h30v70H50z" fill="' + K + '"/><path d="M31 74V46M21 57l10-11 10 11M65 48v28M55 65l10 11 10-11" fill="none" stroke="' + W + '" stroke-width="6"/><path d="M36 8h24v10H36z" fill="' + K + '"/>'],
    // One line of text so long it has to turn round three times.
    "Long Titles": [PINK,
      '<path d="M0 18h72l10 10v2l-10 10H24L14 50v2l10 10h48l10 10v2L72 84H0" fill="none" stroke="' + K + '" stroke-width="10"/><path d="M0 84h34" stroke="' + W + '" stroke-width="10"/>'],
    // An awning over one tangerine.
    "Fruit Stand": [LIME,
      '<path d="M8 10h80v18l-10 10-10-10-10 10-10-10-10 10-10-10-10 10L8 28z" fill="' + K + '"/><path d="M28 10h10v23l-10-5zM58 10h10v18l-10 5z" fill="' + W + '"/>' +
      '<circle cx="48" cy="68" r="20" fill="#F2600C"/><path d="M48 50V42l10-0" stroke="' + K + '" stroke-width="5" fill="none"/>'],
    // A lit window and a late moon.
    "Small Hours": [PLUM,
      '<path d="M66 12a24 24 0 1 0 18 38A20 20 0 0 1 66 12z" fill="' + PINK + '"/><path d="M10 50h32v32H10z" fill="' + Y + '"/><path d="M26 50v32M10 66h32" stroke="' + PLUM + '" stroke-width="5"/><path d="M4 86h88" stroke="' + PINK + '" stroke-width="6"/>']
  };
  return function (album) {
    var a = art[album] || [K, '<circle cx="48" cy="48" r="26" fill="none" stroke="#fff" stroke-width="12"/>'];
    return '<svg class="cover" viewBox="0 0 96 96" aria-hidden="true"><path fill="' + a[0] + '" d="M0 0h96v96H0z"/><g>' + a[1] + "</g></svg>";
  };
})();
