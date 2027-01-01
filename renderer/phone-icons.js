// PHONE ICONS: the same line drawings the laptop's menu uses (renderer/index.html, module.json / addon.json "icon"), so a page
// looks the same on both. Pages that only exist on the phone get new drawings in the same style: 24x24 box centred on 0,
// 1.2 px lines in currentColor, no fill except small dots. PhoneIcon(id, fallback) gives an <svg>, or the old text sign when
// a page has no drawing yet. Loads before phone.js.
(() => {
  const g = (inner, w = 1.2) => `<g fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${inner}</g>`;
  const HEX = 'points="0,-10 8.7,-5 8.7,5 0,10 -8.7,5 -8.7,-5"';
  const I = {
    // from the laptop's menu
    ops: g(`<polygon ${HEX}/><polygon points="0,-10 8.7,5 -8.7,5"/><polygon points="0,10 8.7,-5 -8.7,-5"/><circle r="2.2"/>`),
    music: g('<circle r="10"/><circle r="6.2"/><circle r="2.2"/><path d="M0,-10 A10,10 0 0 1 10,0" stroke-width="2.2"/><path d="M-6.2,0 A6.2,6.2 0 0 1 0,-6.2" stroke-width="1.8"/>'),
    notes: g('<path d="M-7,-10 H5 L8,-7 V10 H-7 Z"/><path d="M-4,-5 H4 M-4,-1 H4 M-4,3 H1"/><circle cx="5" cy="6" r="2.4"/><path d="M5,3.6 V2.5"/>'),
    claude: g('<path d="M0,-10 L1.6,-3.2 L8.5,-6.5 L4.2,-1 L10,0 L4.2,1 L8.5,6.5 L1.6,3.2 L0,10 L-1.6,3.2 L-8.5,6.5 L-4.2,1 L-10,0 L-4.2,-1 L-8.5,-6.5 L-1.6,-3.2Z"/><circle r="1.4" fill="currentColor"/>'),
    lists: g(`<polygon ${HEX}/><path d="M-4,0 L-1,3 L5,-4" stroke-width="1.6"/>`),
    control: g('<circle r="3.4"/><path d="M0,-10.5V-7M0,7V10.5M-10.5,0H-7M7,0H10.5M-7.4,-7.4L-5,-5M5,5L7.4,7.4M-7.4,7.4L-5,5M5,-5L7.4,-7.4"/><circle r="7" stroke-dasharray="2.2 2"/>'),
    deep: g('<circle r="9"/><circle r="5"/><path d="M0,-12V-5M0,5V12M-12,0H-5M5,0H12"/>'),
    budget: g('<circle r="9.5"/><path d="M3,-3.5 C1,-5.5 -3,-4.5 -3,-2 C-3,1 3,0 3,2.5 C3,5 -1,5.5 -3,3.5 M0,-6.5 V6.5"/>'),
    markets: g('<path d="M-6,-9V8M0,-6V9M6,-10V6"/><rect x="-8" y="-4" width="4" height="8"/><rect x="-2" y="-1" width="4" height="7"/><rect x="4" y="-7" width="4" height="9"/>'),
    watch: g('<circle r="6.2"/><path d="M-3.8,-5 L-2.8,-10 H2.8 L3.8,-5 M-3.8,5 L-2.8,10 H2.8 L3.8,5"/><path d="M0,-3.4 V0 L2.4,1.6"/>'),
    whiteboard: g('<rect x="-10" y="-8" width="20" height="14"/><rect x="-7" y="-5" width="5" height="4"/><rect x="2" y="-1" width="5" height="4"/><path d="M-2,-3 L2,1"/><path d="M-4,6 L-6,10 M4,6 L6,10"/>'),
    camp: g('<path d="M-10,8 L0,-9 L10,8 Z"/><path d="M0,-9 L0,8" opacity=".55"/><path d="M-3,8 L0,2 L3,8"/>', 1.3),
    more: g('<circle r="9.5"/><circle r="6" opacity=".7"/><circle r="2.5" opacity=".5"/><path d="M0,0 L6.7,-6.7" stroke-width="1.6"/><circle cx="4" cy="-2" r="1.1" fill="currentColor"/>'),
    life: g('<path d="M-9,1H-5L-3,-5L0,7L3,-8L5,1H9"/><circle r="9.5" opacity=".45"/>'),
    guitar: g('<g transform="rotate(38)"><path d="M-1.1,-1.6C-3.4,-1.8 -4.5,-0.4 -4.2,1.3C-4,2.5 -3.5,2.9 -3.9,3.8C-4.4,4.8 -5.6,5.6 -5.5,7.8C-5.3,10.4 -3,11.4 0,11.4C3,11.4 5.3,10.4 5.5,7.8C5.6,5.6 4.4,4.8 3.9,3.8C3.5,2.9 4,2.5 4.2,1.3C4.5,-0.4 3.4,-1.8 1.1,-1.6"/><path d="M-0.95,1.6V-8.4H0.95V1.6"/><path d="M-1.5,-8.4L-1.9,-12H1.9L1.5,-8.4Z"/><circle cy="6.2" r="1.6"/></g>'),
    // phone-only pages, same style
    phone: g('<rect x="-6" y="-10.5" width="12" height="21" rx="2"/><path d="M-2,-8 H2"/><circle cy="7.6" r="0.9" fill="currentColor"/>'),
    home: g('<rect x="-9.5" y="-7.5" width="19" height="12" rx="1"/><path d="M-11.5,7 H11.5 L10,9 H-10 Z"/><path d="M-6,1 L-3,-2 L0,0 L4,-4" opacity=".75"/>'),
    laptop: g('<rect x="-9.5" y="-7.5" width="19" height="12" rx="1"/><path d="M-11.5,7 H11.5 L10,9 H-10 Z"/><path d="M-6,1 L-3,-2 L0,0 L4,-4" opacity=".75"/>'),
    files: g('<path d="M-10,-7 H-3.5 L-1.5,-4.5 H10 V8 H-10 Z"/><path d="M-10,-1.5 H10" opacity=".55"/>'),
    grocery: g('<path d="M-8,-3 H8 L6.5,9 H-6.5 Z"/><path d="M-4,-3 V-5.5 A4,4 0 0 1 4,-5.5 V-3"/>'),
    vj: g('<circle r="3.2"/><path d="M0,-10.5 V-6.5 M0,6.5 V10.5 M-10.5,0 H-6.5 M6.5,0 H10.5 M-7.4,-7.4 L-4.6,-4.6 M4.6,4.6 L7.4,7.4 M-7.4,7.4 L-4.6,4.6 M4.6,-4.6 L7.4,-7.4"/>'),
    inbox: g('<path d="M-10,2 L-7,-8 H7 L10,2 V8 H-10 Z"/><path d="M-10,2 H-4 L-2.5,4.5 H2.5 L4,2 H10"/><path d="M0,-6 V0.5 M-2.5,-2 L0,0.5 L2.5,-2"/>'),
    jobs: g('<path d="M-6,-10 H6 M-6,10 H6 M-5,-10 C-5,-3 5,-3 5,0 C5,3 -5,3 -5,10 M5,-10 C5,-3 -5,-3 -5,0 M5,10 C5,6 2,4.5 0,4.5 C-2,4.5 -5,6 -5,10"/>'),
    full: g('<rect x="-10" y="-8" width="20" height="16" rx="1"/><path d="M-10,-4 H10"/><path d="M-4,-8 V8" opacity=".55"/>'),
    screen: g('<rect x="-10" y="-8" width="20" height="13" rx="1"/><path d="M-4,9 H4 M0,5 V9 M-2,-5 L4,-1 L1,0 L0,3 Z"/>'),
    mouse: g('<rect x="-6" y="-10" width="12" height="20" rx="6"/><path d="M0,-10 V-3 M-6,-3 H6"/>'),
    maps: g('<rect x="-6" y="-6" width="12" height="12" rx="1"/><rect x="-2.5" y="-2.5" width="5" height="5"/><path d="M-3,-6 V-10 M0,-6 V-10 M3,-6 V-10 M-3,6 V10 M0,6 V10 M3,6 V10 M-6,-3 H-10 M-6,0 H-10 M-6,3 H-10 M6,-3 H10 M6,0 H10 M6,3 H10"/>'),
    hardware: g('<path d="M-3,-10 H3 V-4 H-3 Z"/><path d="M0,-4 V10 M0,2 L-6,-2 V-5 M0,5 L6,1 V-2"/><circle cx="-6" cy="-6.5" r="1.4"/><rect x="4.6" y="-4.6" width="2.8" height="2.8"/>'),
    gigdesk: g('<circle cx="-2" r="8"/><circle cx="-2" r="2"/><path d="M9.5,-9 V3 L5,6.5" stroke-width="1.4"/><circle cx="9.5" cy="-9" r="1.2" fill="currentColor"/>'),
    cal: g('<rect x="-9.5" y="-8" width="19" height="17.5" rx="1"/><path d="M-9.5,-3 H9.5 M-5,-10.5 V-6 M5,-10.5 V-6"/><path d="M-5.5,1.5 H-3.5 M-1,1.5 H1 M3.5,1.5 H5.5 M-5.5,5.5 H-3.5 M-1,5.5 H1" stroke-width="1.6"/>'),
    photos: g('<rect x="-10" y="-7" width="20" height="15" rx="1.2"/><path d="M-10,5 L-4,-1 L1,4 L4,1 L10,6"/><circle cx="4.5" cy="-3" r="1.6"/>'),
  };
  I.hub = ''; // (the middle button is the HYPERSPACE mark itself, phone.js)
  window.PhoneIcons = I;
  window.PhoneIcon = (id, fallback = '') => (I[id] ? `<svg viewBox="-12 -12 24 24" aria-hidden="true">${I[id]}</svg>` : fallback);
})();
