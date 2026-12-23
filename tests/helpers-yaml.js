// Minimal YAML parser for the workflow templates (no dependencies), shared by the template tests.
function stripInlineComment(raw) {
  let quote = null;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (quote) {
      if (ch === quote && (quote === "'" || raw[i - 1] !== '\\')) {
        quote = null;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === '#' && (i === 0 || /\s/.test(raw[i - 1]))) {
      return raw.slice(0, i).trimEnd();
    }
  }
  if (quote) {
    throw new SyntaxError(`Unterminated string literal: ${raw}`);
  }
  return raw.trimEnd();
}

function parseScalar(raw) {
  const s = raw.trim();
  if (s === '') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?\d+$/.test(s)) return Number(s);
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) {
    return s.slice(1, -1).replace(/''/g, "'");
  }
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) {
    return s.slice(1, -1).replace(/\\"/g, '"');
  }
  if (s.startsWith('[') && s.endsWith(']')) {
    const inner = s.slice(1, -1).trim();
    if (!inner) return [];
    return inner.split(',').map((item) => parseScalar(item));
  }
  if (s.startsWith('[') || s.startsWith('{')) {
    throw new SyntaxError(`Unsupported or unclosed flow collection: ${s}`);
  }
  return s;
}

function splitKeyValue(content, lineNo) {
  let quote = null;
  for (let i = 0; i < content.length; i += 1) {
    const ch = content[i];
    if (quote) {
      if (ch === quote && (quote === "'" || content[i - 1] !== '\\')) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (ch === ':' && (i === content.length - 1 || /\s/.test(content[i + 1]))) {
      const key = parseScalar(content.slice(0, i));
      if (typeof key !== 'string' || !key) {
        throw new SyntaxError(`Line ${lineNo}: invalid mapping key`);
      }
      return { key, rest: content.slice(i + 1).trim() };
    }
  }
  throw new SyntaxError(`Line ${lineNo}: expected "key: value" mapping entry, got "${content}"`);
}

export function parseYaml(text) {
  const rawLines = text.replace(/\r\n/g, '\n').split('\n');
  const lines = rawLines.map((line, i) => {
    if (line.includes('\t')) {
      throw new SyntaxError(`Line ${i + 1}: tabs are not allowed in YAML indentation`);
    }
    const indent = line.match(/^ */)[0].length;
    const stripped = stripInlineComment(line.slice(indent)).trimEnd();
    return { lineNo: i + 1, raw: line, indent, content: stripped };
  });

  let idx = 0;
  function skipBlank() {
    while (idx < lines.length && lines[idx].content === '') idx += 1;
  }

  function parseBlock(minIndent) {
    skipBlank();
    if (idx >= lines.length || lines[idx].indent < minIndent) return null;
    const baseIndent = lines[idx].indent;
    if (lines[idx].content === '-' || lines[idx].content.startsWith('- ')) {
      return parseSequence(baseIndent);
    }
    return parseMapping(baseIndent);
  }

  function parseBlockScalar(parentIndent) {
    const startIdx = idx;
    let blockIndent = null;
    const out = [];
    while (idx < lines.length) {
      const entry = lines[idx];
      if (entry.raw.trim() === '') {
        if (blockIndent !== null) out.push('');
        idx += 1;
        continue;
      }
      if (entry.indent <= parentIndent) break;
      if (blockIndent === null) blockIndent = entry.indent;
      if (entry.indent < blockIndent) {
        throw new SyntaxError(`Line ${entry.lineNo}: invalid block scalar indentation`);
      }
      out.push(entry.raw.slice(blockIndent));
      idx += 1;
    }
    if (idx === startIdx || blockIndent === null) {
      throw new SyntaxError(`Line ${lines[startIdx - 1].lineNo}: empty block scalar`);
    }
    while (out.length > 0 && out[out.length - 1] === '') out.pop();
    return `${out.join('\n')}\n`;
  }

  function setUnique(obj, key, value, lineNo) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      throw new SyntaxError(`Line ${lineNo}: duplicate mapping key "${key}"`);
    }
    obj[key] = value;
  }

  function parseMapping(baseIndent) {
    const obj = {};
    while (true) {
      skipBlank();
      if (idx >= lines.length || lines[idx].indent < baseIndent) break;
      const entry = lines[idx];
      if (entry.indent !== baseIndent) {
        throw new SyntaxError(`Line ${entry.lineNo}: unexpected indentation ${entry.indent} (expected ${baseIndent})`);
      }
      if (entry.content === '-' || entry.content.startsWith('- ')) break;

      const { key, rest } = splitKeyValue(entry.content, entry.lineNo);
      idx += 1;

      if (rest === '|') {
        setUnique(obj, key, parseBlockScalar(baseIndent), entry.lineNo);
      } else if (rest === '') {
        skipBlank();
        if (idx < lines.length && lines[idx].indent > baseIndent) {
          setUnique(obj, key, parseBlock(baseIndent + 1), entry.lineNo);
        } else if (
          idx < lines.length &&
          lines[idx].indent === baseIndent &&
          (lines[idx].content === '-' || lines[idx].content.startsWith('- '))
        ) {
          setUnique(obj, key, parseSequence(baseIndent), entry.lineNo);
        } else {
          setUnique(obj, key, null, entry.lineNo);
        }
      } else {
        setUnique(obj, key, parseScalar(rest), entry.lineNo);
      }
    }
    return obj;
  }

  function parseSequence(baseIndent) {
    const arr = [];
    while (true) {
      skipBlank();
      if (idx >= lines.length || lines[idx].indent < baseIndent) break;
      const entry = lines[idx];
      if (entry.indent !== baseIndent) {
        throw new SyntaxError(`Line ${entry.lineNo}: unexpected sequence indentation ${entry.indent}`);
      }
      if (entry.content !== '-' && !entry.content.startsWith('- ')) break;

      const afterDash = entry.content.slice(1).trim();
      const itemIndent = entry.indent + 2;
      idx += 1;

      if (afterDash === '') {
        arr.push(parseBlock(itemIndent));
      } else if (/^[^'"]*:\s|^[^'"]*:$/.test(afterDash) || /^['"][^'"]+['"]:(?:\s|$)/.test(afterDash)) {
        const item = {};
        const { key, rest } = splitKeyValue(afterDash, entry.lineNo);
        if (rest === '|') {
          setUnique(item, key, parseBlockScalar(itemIndent), entry.lineNo);
        } else if (rest === '') {
          skipBlank();
          if (idx < lines.length && lines[idx].indent > itemIndent) {
            setUnique(item, key, parseBlock(itemIndent + 1), entry.lineNo);
          } else {
            setUnique(item, key, null, entry.lineNo);
          }
        } else {
          setUnique(item, key, parseScalar(rest), entry.lineNo);
        }
        skipBlank();
        if (idx < lines.length && lines[idx].indent === itemIndent) {
          const restMap = parseMapping(itemIndent);
          for (const [k, v] of Object.entries(restMap)) {
            setUnique(item, k, v, entry.lineNo);
          }
        }
        arr.push(item);
      } else {
        arr.push(parseScalar(afterDash));
      }
    }
    return arr;
  }

  const doc = parseBlock(0);
  skipBlank();
  if (idx < lines.length) {
    throw new SyntaxError(`Line ${lines[idx].lineNo}: unexpected trailing content`);
  }
  return doc;
}
