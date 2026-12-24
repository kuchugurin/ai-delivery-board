// Once an hour, by the means of the system: Task Scheduler on Windows, cron elsewhere. What runs is a copy of the program that was started
// by the person, not whatever is the newest in npm that hour.
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { home, shipped } from '../home.ts';

const TASK = 'OnMyOK - costs';
export const MARK = '# onmyok-costs';

/** The lines of cron with ours in place of the one that was there; `null`: without it. */
export function cronWith(lines: string, command: string | null, minute: number): string {
  const others = lines.split('\n').filter((l) => l.trim() !== '' && !l.endsWith(MARK));
  // A percent sign is a new line for cron.
  const ours = command === null ? [] : [`${minute} * * * * ${command.replaceAll('%', '\\%')} ${MARK}`];
  const all = [...others, ...ours];
  return all.length === 0 ? '' : `${all.join('\n')}\n`;
}

const powershell = (script: string, env: Record<string, string> = {}): void =>
  void execFileSync('powershell', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(`$ErrorActionPreference='Stop';$ProgressPreference='SilentlyContinue';${script}`, 'utf16le').toString('base64')], {
    env: { ...process.env, ...env }, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true,
  });

const program = (): string => home('program');

/** Puts the copy in its place. Returns the file to start. */
function install(): string {
  const cli = join(program(), 'bin', 'cli.mjs');
  if (shipped('bin/cli.mjs') === cli) return cli; // the copy itself is running
  rmSync(program(), { recursive: true, force: true });
  mkdirSync(program(), { recursive: true });
  for (const part of ['bin', 'dist-server', 'package.json']) cpSync(shipped(part), join(program(), part), { recursive: true });
  return cli;
}

const versionIn = (file: string): string => (JSON.parse(readFileSync(file, 'utf8')) as { version: string }).version;
/** A newer program that is started by hand takes the place of the copy, or the two would count differently in turn. `true`: it did. */
export function renew(): boolean {
  const copy = join(program(), 'package.json');
  if (!existsSync(copy) || versionIn(copy) === versionIn(shipped('package.json'))) return false;
  install();
  return true;
}

/** Returns what the person has to do by themselves, if anything. */
export function everyHour(minute = Math.floor(Math.random() * 60)): string | null {
  const cli = install();
  if (process.platform === 'win32') {
    powershell(
      `$a=New-ScheduledTaskAction -Execute "$env:SystemRoot\\System32\\conhost.exe" -Argument ('--headless "' + $env:OMO_NODE + '" "' + $env:OMO_CLI + '" costs --home "' + $env:OMO_HOME + '"');` +
        `$t=New-ScheduledTaskTrigger -Once -At (Get-Date).Date.AddMinutes([int]$env:OMO_MINUTE) -RepetitionInterval (New-TimeSpan -Hours 1);` +
        `$s=New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -RunOnlyIfNetworkAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 30);` +
        `Register-ScheduledTask -TaskName '${TASK}' -Description 'Sends what agents cost to your OnMyOK board: numbers only' -Action $a -Trigger $t -Settings $s -Force | Out-Null`,
      { OMO_NODE: process.execPath, OMO_CLI: cli, OMO_HOME: home(), OMO_MINUTE: String(minute) },
    );
    return null;
  }
  const command = `"${process.execPath}" "${cli}" costs --home "${home()}" >/dev/null 2>&1`;
  const now = spawnSync('crontab', ['-l'], { encoding: 'utf8' });
  const done = now.error ? null : spawnSync('crontab', ['-'], { input: cronWith(now.status === 0 ? now.stdout : '', command, minute), encoding: 'utf8' });
  return done?.status === 0 ? null : `cron did not take the task. Let anything you like run this once an hour: ${command}`;
}

export function notAnyMore(): void {
  if (process.platform === 'win32') powershell(`Get-ScheduledTask -TaskName '${TASK}' -ErrorAction SilentlyContinue | Unregister-ScheduledTask -Confirm:$false`);
  else {
    const now = spawnSync('crontab', ['-l'], { encoding: 'utf8' });
    if (!now.error && now.status === 0 && now.stdout.includes(MARK)) spawnSync('crontab', ['-'], { input: cronWith(now.stdout, null, 0), encoding: 'utf8' });
  }
  if (existsSync(program()) && shipped('bin/cli.mjs') !== join(program(), 'bin', 'cli.mjs')) rmSync(program(), { recursive: true, force: true });
}
