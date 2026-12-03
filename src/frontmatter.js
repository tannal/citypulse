/**
 * Lightweight YAML Frontmatter parser & serializer for Markdown-as-Database.
 * Zero external dependencies.
 */

function parseFrontmatter(raw) {
  const text = String(raw || '').replace(/\r\n/g, '\n');
  if (!text.startsWith('---\n')) {
    return { data: {}, content: text.trim() };
  }
  const endIdx = text.indexOf('\n---', 4);
  if (endIdx === -1) {
    return { data: {}, content: text.trim() };
  }

  const yamlBlock = text.slice(4, endIdx);
  const content = text.slice(endIdx + 4).replace(/^\n+/, '').trim();
  const data = {};
  const lines = yamlBlock.split('\n');
  let currentArrayKey = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim() || line.trim().startsWith('#')) continue;

    if (currentArrayKey && /^\s+-\s+/.test(line)) {
      const val = line.replace(/^\s+-\s+/, '').trim();
      data[currentArrayKey].push(parseScalar(val));
      continue;
    }

    const match = line.match(/^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/);
    if (match) {
      const key = match[1];
      const valStr = match[2].trim();
      if (valStr === '') {
        data[key] = [];
        currentArrayKey = key;
      } else {
        currentArrayKey = null;
        data[key] = parseScalar(valStr);
      }
    }
  }

  return { data, content };
}

function parseScalar(val) {
  if (val === 'true') return true;
  if (val === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(val)) return Number(val);
  if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
    return val.slice(1, -1);
  }
  if (val.startsWith('[') && val.endsWith(']')) {
    return val
      .slice(1, -1)
      .split(',')
      .map((s) => parseScalar(s.trim()))
      .filter((s) => s !== '');
  }
  return val;
}

function serializeFrontmatter(data, content) {
  const lines = ['---'];
  for (const [key, val] of Object.entries(data)) {
    if (val === undefined || val === null) continue;
    if (Array.isArray(val)) {
      lines.push(`${key}:`);
      for (const item of val) {
        lines.push(`  - ${formatScalar(item)}`);
      }
    } else {
      lines.push(`${key}: ${formatScalar(val)}`);
    }
  }
  lines.push('---', '', String(content || '').trim(), '');
  return lines.join('\n');
}

function formatScalar(val) {
  if (typeof val === 'boolean' || typeof val === 'number') return String(val);
  const s = String(val);
  if (/[:#\n"']/.test(s) || /^\s|\s$/.test(s) || /^0\d+$/.test(s)) {
    return JSON.stringify(s);
  }
  return s;
}

module.exports = { parseFrontmatter, serializeFrontmatter };
