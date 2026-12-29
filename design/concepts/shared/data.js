// Shared mock data for the five style concepts. All artists and songs are invented.
window.MOCK = {
  room: "Mopidy Coffee",
  listeners: 6,
  volume: 62,
  muted: false,
  modes: { repeat: false, random: false, single: false, consume: true },
  state: "playing",
  positionMs: 94000,
  currentTlid: 3,
  sources: [
    { scheme: "local", name: "Local", status: "done", ms: 60 },
    { scheme: "spotify", name: "Spotify", status: "done", ms: 540 },
    { scheme: "youtube", name: "YouTube", status: "searching", ms: null },
    { scheme: "soundcloud", name: "SoundCloud", status: "failed", ms: null }
  ],
  // The queue. The entry with tlid === currentTlid is playing; the ones before it have been played.
  queue: [
    { tlid: 1, title: "Paper Lanterns", artist: "Halden Row", album: "Low Season", lengthMs: 214000, source: "local" },
    { tlid: 2, title: "Mưa Trên Mái Tôn", artist: "Trạm Hiên", album: "Phố Không Ngủ", lengthMs: 251000, source: "youtube" },
    { tlid: 3, title: "Second Cup", artist: "Odette Marlowe", album: "Kitchen Radio", lengthMs: 228000, source: "spotify" },
    { tlid: 4, title: "Night Bus to Harbour Street", artist: "The Quiet Engines", album: "Timetable", lengthMs: 305000, source: "spotify" },
    { tlid: 5, title: "Glass Elevator", artist: "Pilot Ines", album: "Ground Floor", lengthMs: 187000, source: "local" },
    { tlid: 6, title: "Chiều Thứ Bảy", artist: "Trạm Hiên", album: "Phố Không Ngủ", lengthMs: 236000, source: "youtube" },
    { tlid: 7, title: "Everything We Said We Would Do Before the Summer Was Over", artist: "Marrow & Finch feat. Odette Marlowe", album: "Long Titles", lengthMs: 342000, source: "soundcloud" },
    { tlid: 8, title: "Tangerine", artist: "Suki Dram", album: "Fruit Stand", lengthMs: 172000, source: "spotify" },
    { tlid: 9, title: "Slow Machine", artist: "The Quiet Engines", album: "Timetable", lengthMs: 278000, source: "local" }
  ],
  // Search for "odette": results grouped the way the real app will group them.
  search: {
    query: "odette",
    tracks: [
      { title: "Second Cup", artist: "Odette Marlowe", album: "Kitchen Radio", lengthMs: 228000, source: "spotify", inQueue: true },
      { title: "Steam", artist: "Odette Marlowe", album: "Kitchen Radio", lengthMs: 199000, source: "spotify" },
      { title: "Window Seat", artist: "Odette Marlowe", album: "Kitchen Radio", lengthMs: 243000, source: "local" },
      { title: "Odette", artist: "Halden Row", album: "Low Season", lengthMs: 221000, source: "local" },
      { title: "Borrowed Coat", artist: "Odette Marlowe", album: "Small Hours", lengthMs: 264000, source: "spotify" }
    ],
    artists: [
      { name: "Odette Marlowe", albums: 3, source: "spotify" },
      { name: "Odette & the Weather", albums: 1, source: "local" }
    ],
    albums: [
      { title: "Kitchen Radio", artist: "Odette Marlowe", year: 2024, tracks: 11, source: "spotify" },
      { title: "Small Hours", artist: "Odette Marlowe", year: 2021, tracks: 9, source: "spotify" },
      { title: "Low Season", artist: "Halden Row", year: 2023, tracks: 10, source: "local" }
    ]
  }
};
