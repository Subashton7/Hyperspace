// Converts MilkDrop .milk presets off the main thread so importing a big folder never stalls the UI.
self.window = self; self.document = self.document || { currentScript: { src: '' }, createTextNode: () => ({}), getElementsByTagName: () => [] };
importScripts('node_modules/milkdrop-preset-converter/dist/milkdrop-preset-converter.min.js');
const mpc = self.milkdropPresetConverter;
self.onmessage = async (e) => {
  const { id, text } = e.data;
  try {
    const preset = await mpc.convertPreset(text, async (shader) => { try { return await mpc.convertShader(shader); } catch (er) { return ''; } });
    self.postMessage({ id, preset: JSON.parse(JSON.stringify(preset)) });
  } catch (er) { self.postMessage({ id, error: String(er && er.message || er) }); }
};
