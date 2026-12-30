/* The river window: settings. Every one can also be given in the address for a look, e.g. river.html?take=2&dep=split */
window.RIVER_CONFIG = {
  take: 1,                 // 1 the river window as designed · 2 with Poster colours and two of its blocks · 3 the bolder mix
  departures: "one",       // "one": train, ferry and leave times in one block · "split": the ferries written on the water, as first drawn
  goMinutes: 120,          // the leaving block grows when the next event is this near
  nearMinutes: 30,         // and the leave-by time becomes the loudest thing when you must go within this
  dimFrom: 1, dimTo: 5,    // hours of the night when the whole screen goes dimmer
  dimDepth: 0.5,           // how much darker then (0 none .. 1 black)
  nightSkip: ["Shibuya", "Shinjuku", "Times Square"],   // cameras too bright for a dark room: left out at night
  camRotateMin: 15,        // minutes per camera
  camZoom: 1.18,           // the video is shown a little larger than the disc so the player chrome falls outside it
  camCrop: { "NYC Harbor": { x: 0.4, y: 0.44, zoom: 1.25 } },             // per camera label: { x: 0..1, y: 0..1, zoom } to choose the part of the picture inside the disc
  fallFps: 10,             // steps a second for falling snow and rain (0: every frame, smoother, and far more work without a graphics card)
  shiftPx: 7               // the picture moves by up to this many pixels every few minutes, against burn-in
};
