// Business settings saved in a JSON file (Node server). Types and validation live in settingsCore.ts.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { envDefaults, validate, type Settings } from './settingsCore';

export * from './settingsCore';

export class SettingsStore {
  private current: Settings;

  constructor(private file: string | null, defaults: Settings = envDefaults(process.env)) {
    this.current = defaults;
    if (file) {
      try {
        this.current = validate(JSON.parse(readFileSync(file, 'utf8')), defaults);
      } catch {
        /* no saved settings yet: keep defaults */
      }
    }
  }

  get(): Settings {
    return this.current;
  }

  update(patch: Record<string, unknown>): Settings {
    this.current = validate(patch, this.current);
    if (this.file) {
      mkdirSync(path.dirname(this.file), { recursive: true });
      // Holds the payment secret key: readable by the server's user only.
      writeFileSync(`${this.file}.tmp`, JSON.stringify(this.current, null, 1), { mode: 0o600 });
      renameSync(`${this.file}.tmp`, this.file);
    }
    return this.current;
  }
}
