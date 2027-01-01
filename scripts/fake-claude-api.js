// Test double for the Claude API client (used only by dev checks: HS_CLAUDE_API_FAKE=scripts/fake-claude-api.js).
// Never calls the network, never spends credit. Behaviour depends on the last user text:
//   "read ..."  -> asks for the read_file tool on package.json, then answers
//   "slow ..."  -> streams slowly (to test STOP)
//   "music ..." -> music_search for "test artist", then music_show with what it found
//   "badkey"    -> fails like a rejected key (HTTP 401)
//   anything else -> a short streamed answer with a thinking summary
class FakeStream {
  constructor(params) { this.params = params; this.h = {}; this.aborted = false; }
  on(ev, fn) { (this.h[ev] ||= []).push(fn); return this; }
  emit(ev, x) { for (const fn of this.h[ev] || []) fn(x); }
  abort() { this.aborted = true; }
  async finalMessage() {
    const msgs = this.params.messages, last = msgs[msgs.length - 1];
    const lastText = (Array.isArray(last.content) ? last.content : []).filter((b) => b.type === 'text').map((b) => b.text).join(' ');
    const toolResult = (Array.isArray(last.content) ? last.content : []).find((b) => b.type === 'tool_result');
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    if (/badkey/.test(lastText)) throw Object.assign(new Error('401 invalid x-api-key'), { status: 401 });
    const id = 'msg_' + Math.random().toString(36).slice(2, 8);
    this.emit('streamEvent', { type: 'message_start', message: { id } });
    const usage = { input_tokens: 1000, cache_read_input_tokens: 500, cache_creation_input_tokens: 0, output_tokens: 200 };
    // FORGE (modules/forge): the "You build tiny single-page web apps" prompt -> answers with a small page; "<current_tab>" = a change request.
    if (/build tiny single-page web apps/.test(String(this.params.system || ''))) {
      if (process.env.FAKE_CLAUDE_LOG) { try { require('fs').appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({ tools: (this.params.tools || []).map((t) => t.name || t.type), betas: this.params.betas || null }) + '\n'); } catch {} }
      const cur = /<current_tab>\n([\s\S]*?)\n<\/current_tab>/.exec(lastText), ins = (/<instruction>\n([\s\S]*?)\n<\/instruction>/.exec(lastText) || /<request>\n([\s\S]*?)\n<\/request>/.exec(lastText) || [0, ''])[1];
      let page;
      if (/nopage/.test(ins)) page = 'I would love to help, but here is only talk.';
      else if (cur) page = '```html\n' + cur[1].replace('</body>', `<p id="changed">CHANGED: ${ins.replace(/[<>&]/g, '')}</p></body>`) + '\n```\nDone.';
      else page = '```html\n<!doctype html><html><head><title>Plants</title>' + (/outside/.test(ins) ? '<link rel="stylesheet" href="https://fonts.example.invalid/x.css"><script src="https://evil.example.invalid/x.js"></script>' : '') + '<style>body{padding:12px}</style></head><body><h1>PLANTS</h1><div id="n">0</div><button id="b">+1</button><script>let n=0;forge.load().then(v=>{n=(v&&v.n)||0;n0()});function n0(){document.getElementById("n").textContent=n}document.getElementById("b").onclick=()=>{n++;n0();forge.save({n})}</script></body></html>\n```\nMade it.';
      this.emit('streamEvent', { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
      for (const p of page.match(/[\s\S]{1,40}/g)) { if (this.aborted) throw Object.assign(new Error('Request was aborted.'), { name: 'APIUserAbortError' }); this.emit('streamEvent', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: p } }); await wait(12); }
      return { id, model: this.params.model, role: 'assistant', content: [{ type: 'text', text: page }], stop_reason: 'end_turn', usage };
    }
    // HYPERSPACE tools the page offers: "todo ..." -> todo_add, "notes ..." -> notes_search, "accent ..." -> app_set, "status" -> app_status
    const has = (n) => (this.params.tools || []).some((t) => t.name === n);
    // "agent <tool_name> {json input}" -> calls exactly that HYPERSPACE tool (dev check HS_CLAUDEAGENT)
    const ag = !toolResult && /^agent (\w+)\s*(\{.*\})?\s*$/s.exec(lastText.trim());
    if (ag && has(ag[1])) {
      let input = {}; try { input = ag[2] ? JSON.parse(ag[2]) : {}; } catch {}
      const tu = { type: 'tool_use', id: 'toolu_agent_' + ag[1], name: ag[1], input };
      this.emit('streamEvent', { type: 'content_block_start', index: 0, content_block: { ...tu, input: {} } });
      return { id, model: this.params.model, role: 'assistant', content: [tu], stop_reason: 'tool_use', usage };
    }
    const want = !toolResult && (/todo/.test(lastText) && has('todo_add') ? { name: 'todo_add', input: { text: 'buy SD cards' } }
      : /notes/.test(lastText) && has('notes_search') ? { name: 'notes_search', input: { query: 'weather' } }
      : /accent/.test(lastText) && has('app_set') ? { name: 'app_set', input: { setting: 'accent', value: 'cyan' } }
      : /status/.test(lastText) && has('app_status') ? { name: 'app_status', input: {} }
      : /music/.test(lastText) && has('music_search') ? { name: 'music_search', input: { artist: 'test artist', title: '', album: '', text: '', limit: 50 } } : null);
    // "music ...": music_search -> music_show with the ids it found -> a short answer
    if (toolResult && toolResult.tool_use_id === 'toolu_music_search' && !toolResult.is_error) {
      let ids = []; try { ids = JSON.parse(toolResult.content).tracks.map((t) => t.id); } catch {}
      const tu = { type: 'tool_use', id: 'toolu_music_show', name: 'music_show', input: { title: 'All songs by Test Artist', ids } };
      this.emit('streamEvent', { type: 'content_block_start', index: 0, content_block: { ...tu, input: {} } });
      return { id, model: this.params.model, role: 'assistant', content: [tu], stop_reason: 'tool_use', usage };
    }
    if (want) {
      const tu = { type: 'tool_use', id: 'toolu_' + want.name, ...want };
      this.emit('streamEvent', { type: 'content_block_start', index: 0, content_block: { ...tu, input: {} } });
      return { id, model: this.params.model, role: 'assistant', content: [tu], stop_reason: 'tool_use', usage };
    }
    if (toolResult && /^toolu_(todo|notes|app|music|agent)/.test(toolResult.tool_use_id)) {
      const t = `Tool ${toolResult.is_error ? 'error' : 'result'}: ${String(toolResult.content).slice(0, 300)}`;
      this.emit('streamEvent', { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: t } });
      return { id, model: this.params.model, role: 'assistant', content: [{ type: 'text', text: t }], stop_reason: 'end_turn', usage };
    }
    if (/read/.test(lastText) && !toolResult) {
      const tu = { type: 'tool_use', id: 'toolu_1', name: 'read_file', input: { path: 'package.json', start_line: 1 } };
      this.emit('streamEvent', { type: 'content_block_start', index: 0, content_block: { ...tu, input: {} } });
      return { id, model: this.params.model, role: 'assistant', content: [tu], stop_reason: 'tool_use', usage };
    }
    this.emit('streamEvent', { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '' } });
    this.emit('streamEvent', { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Thinking about it.' } });
    const answer = toolResult ? `I read the file: ${String(toolResult.content).length} characters, starting with ${JSON.stringify(String(toolResult.content).slice(0, 12))}.`
      : `Hello from the fake API. model=${this.params.model} effort=${this.params.output_config && this.params.output_config.effort} tools=${(this.params.tools || []).map((t) => t.name).join(',') || 'none'} images=${msgs.flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((b) => b.type === 'image').length}`;
    const parts = answer.match(/.{1,12}/g);
    for (const p of parts) {
      if (this.aborted) throw Object.assign(new Error('Request was aborted.'), { name: 'APIUserAbortError' });
      this.emit('streamEvent', { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: p } });
      await wait(/slow/.test(lastText) ? 400 : 5);
    }
    return { id, model: this.params.model, role: 'assistant', content: [{ type: 'thinking', thinking: 'Thinking about it.', signature: 'x' }, { type: 'text', text: answer }], stop_reason: 'end_turn', usage };
  }
}
module.exports = class FakeAnthropic {
  constructor(o) { this.key = o && o.apiKey; this.calls = []; const s = (p) => { this.calls.push(p); return new FakeStream(p); }; this.messages = { stream: s }; this.beta = { messages: { stream: s } }; }
  get models() {
    return { list: () => ({ async *[Symbol.asyncIterator]() { for (const id of ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2']) yield { id }; } }) };
  }
};
