import { app } from 'electron'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ENGINES, RESOLVERS } from './config.js'

const DEFAULTS = {
  route: 'tor',
  engine: 'duckduckgo',
  resolver: 'quad9',
  proxy: 'http://127.0.0.1:8080',
  isolate: true,
  bridges: '',
  compact: false,
  bookmarks: []
}

const RULES = {
  route: v => ['tor', 'direct', 'proxy'].includes(v),
  engine: v => Object.hasOwn(ENGINES, v),
  resolver: v => Object.hasOwn(RESOLVERS, v),
  proxy: v => typeof v === 'string' && /^(https?|socks5|socks4):\/\/[^\s/;,=]+:\d{1,5}$/.test(v),
  isolate: v => typeof v === 'boolean',
  bridges: v => typeof v === 'string' && v.length < 20000,
  compact: v => typeof v === 'boolean',
  bookmarks: v => Array.isArray(v) && v.length <= 500 && v.every(b => typeof b?.url === 'string' && typeof b?.title === 'string')
}

const file = () => join(app.getPath('userData'), 'settings.json')

export const settings = { ...DEFAULTS }

export function loadSettings() {
  let saved = {}
  try { saved = JSON.parse(readFileSync(file(), 'utf8')) } catch {}
  for (const key of Object.keys(DEFAULTS)) if (RULES[key](saved[key])) settings[key] = saved[key]
}

export function setSetting(key, value) {
  if (!Object.hasOwn(RULES, key) || !RULES[key](value)) return false
  settings[key] = value
  mkdirSync(app.getPath('userData'), { recursive: true })
  writeFileSync(`${file()}.tmp`, JSON.stringify(settings, null, 2))
  renameSync(`${file()}.tmp`, file())
  return true
}
