#!/usr/bin/env node
/**
 * 舱集版本号同步器：以 config/cabinhub-config.json 的 meta.version 为唯一真源
 * - 校验 version 格式 major.minor.patch
 * - 自动同步 appUpdate.version（保留行内中文注释）
 * - 计算 Android versionCode = major*10000 + minor*100 + patch
 * - 输出 "<versionName> <versionCode>" 供 build-release.bat 传给 Gradle
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const cfgPath = path.join(root, 'config', 'cabinhub-config.json');

function stripJsonComments(text) {
  let out = '';
  let inStr = false;
  let escaped = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      out += ch;
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; out += ch; continue; }
    if (ch === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      if (i < text.length) out += '\n';
      continue;
    }
    out += ch;
  }
  return out;
}

const raw = fs.readFileSync(cfgPath, 'utf8');
const cfg = JSON.parse(stripJsonComments(raw).replace(/^\uFEFF/, ''));
const version = String(cfg.meta?.version || '').trim();
const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(version);
if (!match) {
  console.error(`[CabinHub] meta.version 格式无效：${version || '(空)'}，应为 major.minor.patch，如 0.2.1`);
  process.exit(1);
}
const [major, minor, patch] = match.slice(1).map(Number);
if (major > 99 || minor > 99 || patch > 99) {
  console.error('[CabinHub] versionCode 规则要求 major/minor/patch 每段均不超过 99');
  process.exit(1);
}
const versionCode = major * 10000 + minor * 100 + patch;

// 仅替换 appUpdate 块内的 version 行，保留原有中文行内注释与其余内容
const appUpdateIdx = raw.indexOf('"appUpdate"');
if (appUpdateIdx >= 0) {
  const nextSection = raw.indexOf('\n  "', appUpdateIdx + 1);
  const end = nextSection >= 0 ? nextSection : raw.length;
  const block = raw.slice(appUpdateIdx, end);
  const updatedBlock = block.replace(
    /("version"\s*:\s*")[^"]*(")/,
    (_, head, tail) => `${head}${version}${tail}`
  );
  if (updatedBlock !== block) {
    fs.writeFileSync(cfgPath, raw.slice(0, appUpdateIdx) + updatedBlock + raw.slice(end), 'utf8');
    console.error(`[CabinHub] 已同步 appUpdate.version = ${version}`);
  }
}

console.log(`${version} ${versionCode}`);
