const vm = require('vm');

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img',
  'input', 'link', 'meta', 'param', 'source', 'track', 'wbr'
]);

const RULE_AT_NAMES = new Set([
  'media', 'supports', 'keyframes', '-webkit-keyframes', '-moz-keyframes',
  'document', 'layer', 'container', 'scope', 'starting-style'
]);

function validJs(src) {
  const code = String(src || '');
  if (!code.trim()) return { ok: true };
  try {
    new vm.Script(code);
    return { ok: true };
  } catch (err) {
    const m = err.stack && err.stack.match(/evalmachine\.<anonymous>:(\d+)/);
    return { ok: false, error: (m ? `Line ${m[1]}: ` : '') + err.message };
  }
}

function findUnquotedColon(str) {
  let quote = null, paren = 0, bracket = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (quote) {
      if (ch === '\\') { i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '(') { paren++; continue; }
    if (ch === ')') { paren--; continue; }
    if (ch === '[') { bracket++; continue; }
    if (ch === ']') { bracket--; continue; }
    if (ch === ':' && paren === 0 && bracket === 0) return i;
  }
  return -1;
}

function validateCssDecl(text) {
  if (text.startsWith('@')) return { ok: true };
  const idx = findUnquotedColon(text);
  if (idx === -1) return { ok: false, error: `Missing ":" in CSS declaration "${text.slice(0, 30)}"` };
  const prop = text.slice(0, idx).trim();
  const val = text.slice(idx + 1).trim();
  if (!/^(?:--[a-zA-Z0-9_-]+|[*_-]?[a-zA-Z][a-zA-Z0-9_-]*)$/.test(prop)) {
    return { ok: false, error: `Invalid CSS property "${prop}"` };
  }
  if (!val) return { ok: false, error: `Missing value for CSS property "${prop}"` };
  if (!prop.startsWith('--') && findUnquotedColon(val) !== -1) {
    return { ok: false, error: `Missing ";" in CSS declaration near "${prop}"` };
  }
  return { ok: true };
}

function validateCssNode(node, isRoot, ruleAt) {
  for (const item of node.items) {
    if (item.type === 'block') {
      const atMatch = item.prelude.match(/^@([a-zA-Z-]+)/);
      const childRuleAt = atMatch ? RULE_AT_NAMES.has(atMatch[1].toLowerCase()) : false;
      const res = validateCssNode(item, false, childRuleAt);
      if (!res.ok) return res;
    } else if (isRoot) {
      if (!item.text.startsWith('@') || !item.semi) {
        return { ok: false, error: `Invalid CSS outside rule block: "${item.text.slice(0, 30)}"` };
      }
    } else if (ruleAt) {
      if (!item.text.startsWith('@')) {
        return { ok: false, error: `Expected rule block "{ ... }" inside ${node.prelude.slice(0, 25)}` };
      }
    } else {
      const res = validateCssDecl(item.text);
      if (!res.ok) return res;
    }
  }
  return { ok: true };
}

function validCss(src) {
  const s = String(src || '');
  if (!s.trim()) return { ok: true };
  const root = { prelude: '', items: [] };
  const stack = [root];
  let buf = '', quote = null, paren = 0, bracket = 0;

  for (let i = 0; i < s.length; i++) {
    const ch = s[i], next = s[i + 1];
    if (quote) {
      buf += ch;
      if (ch === '\\' && i + 1 < s.length) { buf += s[++i]; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '/' && next === '*') {
      const close = s.indexOf('*/', i + 2);
      if (close === -1) return { ok: false, error: 'Unclosed CSS comment' };
      buf += ' ';
      i = close + 1;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; buf += ch; continue; }
    if (ch === '(') { paren++; buf += ch; continue; }
    if (ch === ')') {
      if (paren === 0) return { ok: false, error: 'Unexpected ")" in CSS' };
      paren--; buf += ch; continue;
    }
    if (ch === '[') { bracket++; buf += ch; continue; }
    if (ch === ']') {
      if (bracket === 0) return { ok: false, error: 'Unexpected "]" in CSS' };
      bracket--; buf += ch; continue;
    }
    if (paren === 0 && bracket === 0) {
      if (ch === ';') {
        if (buf.trim()) stack[stack.length - 1].items.push({ type: 'stmt', text: buf.trim(), semi: true });
        buf = '';
        continue;
      }
      if (ch === '{') {
        const prelude = buf.trim();
        if (!prelude) return { ok: false, error: 'Missing selector before "{" in CSS' };
        const block = { type: 'block', prelude, items: [] };
        stack[stack.length - 1].items.push(block);
        stack.push(block);
        buf = '';
        continue;
      }
      if (ch === '}') {
        if (stack.length <= 1) return { ok: false, error: 'Unexpected "}" in CSS' };
        if (buf.trim()) stack[stack.length - 1].items.push({ type: 'stmt', text: buf.trim(), semi: false });
        stack.pop();
        buf = '';
        continue;
      }
    }
    buf += ch;
  }

  if (quote) return { ok: false, error: 'Unclosed string in CSS' };
  if (paren > 0) return { ok: false, error: 'Unclosed "(" in CSS' };
  if (bracket > 0) return { ok: false, error: 'Unclosed "[" in CSS' };
  if (stack.length > 1) return { ok: false, error: 'Unclosed "{" in CSS' };
  if (buf.trim()) root.items.push({ type: 'stmt', text: buf.trim(), semi: false });

  return validateCssNode(root, true, false);
}

function findTagEnd(s, start, tagName) {
  let quote = null;
  for (let i = start; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '<') {
      return { ok: false, error: `Unclosed tag <${tagName}>` };
    } else if (ch === '>') {
      return { ok: true, end: i };
    }
  }
  return {
    ok: false,
    error: quote ? `Unclosed quote in <${tagName}> tag` : `Unclosed tag <${tagName}>`
  };
}

function validHtml(src) {
  const s = String(src || '');
  if (!s.trim()) return { ok: true };
  const stack = [];
  let i = 0;

  while (i < s.length) {
    const lt = s.indexOf('<', i);
    if (lt === -1) break;
    i = lt;

    if (s.startsWith('<!--', i)) {
      const end = s.indexOf('-->', i + 4);
      if (end === -1) return { ok: false, error: 'Unclosed HTML comment' };
      i = end + 3;
      continue;
    }

    if (/^<!doctype\b/i.test(s.slice(i))) {
      const res = findTagEnd(s, i + 9, '!doctype');
      if (!res.ok) return res;
      i = res.end + 1;
      continue;
    }

    if (s[i + 1] === '/') {
      const closeMatch = /^<\/([a-zA-Z][a-zA-Z0-9-]*)\s*>/.exec(s.slice(i));
      if (!closeMatch) {
        return { ok: false, error: `Invalid closing tag near "${s.slice(i, i + 20)}"` };
      }
      const tag = closeMatch[1].toLowerCase();
      if (VOID_TAGS.has(tag)) {
        return { ok: false, error: `Void tag <${tag}> should not have a closing tag` };
      }
      if (!stack.length) return { ok: false, error: `Unexpected closing tag </${tag}>` };
      const top = stack.pop();
      if (top !== tag) {
        return { ok: false, error: `Mismatched closing tag </${tag}>, expected </${top}>` };
      }
      i += closeMatch[0].length;
      continue;
    }

    const openMatch = /^<([a-zA-Z][a-zA-Z0-9-]*)/.exec(s.slice(i));
    if (!openMatch) {
      return { ok: false, error: `Invalid or incomplete "<" tag near "${s.slice(i, i + 20)}"` };
    }

    const tag = openMatch[1].toLowerCase();
    const res = findTagEnd(s, i + openMatch[0].length, tag);
    if (!res.ok) return res;

    const attrs = s.slice(i + openMatch[0].length, res.end);
    const selfClose = attrs.trimEnd().endsWith('/');
    i = res.end + 1;

    if (tag === 'script' || tag === 'style' || tag === 'textarea' || tag === 'title') {
      if (selfClose && (stack.includes('svg') || stack.includes('math'))) continue;
      const closeRe = new RegExp(`</${tag}\\s*>`, 'i');
      const closeMatch = closeRe.exec(s.slice(i));
      if (!closeMatch) return { ok: false, error: `Unclosed <${tag}> tag` };
      const inner = s.slice(i, i + closeMatch.index);
      if (tag === 'style') {
        const cssRes = validCss(inner);
        if (!cssRes.ok) return { ok: false, error: `Inline <style>: ${cssRes.error}` };
      } else if (tag === 'script' && !/\bsrc\s*=/i.test(attrs)) {
        const typeM = attrs.match(/\btype\s*=\s*["']?([^"'\s>]+)/i);
        const typeVal = typeM ? typeM[1].toLowerCase() : '';
        if (!typeVal || typeVal === 'text/javascript' || typeVal === 'application/javascript') {
          const jsRes = validJs(inner);
          if (!jsRes.ok) return { ok: false, error: `Inline <script>: ${jsRes.error}` };
        }
      }
      i += closeMatch.index + closeMatch[0].length;
      continue;
    }

    if (VOID_TAGS.has(tag)) continue;
    if (selfClose && (stack.includes('svg') || stack.includes('math'))) continue;
    stack.push(tag);
  }

  if (stack.length) return { ok: false, error: `Unclosed <${stack[stack.length - 1]}> tag` };
  return { ok: true };
}

module.exports = { validHtml, validCss, validJs };
