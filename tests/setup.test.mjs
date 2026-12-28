import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const script = fileURLToPath(new URL('../setup.sh', import.meta.url));

test('setup stops when the old settings link cannot be copied', () => {
	const home = mkdtempSync(join(tmpdir(), 'pi-setup-test-'));
	const agent = join(home, '.pi/agent');
	const bin = join(home, 'bin');
	const settings = join(agent, 'settings.json');
	const missing = join(home, 'missing.json');
	try {
		mkdirSync(agent, { recursive: true });
		mkdirSync(bin);
		writeFileSync(join(bin, 'pi'), '#!/bin/sh\nexit 99\n', { mode: 0o700 });
		symlinkSync(missing, settings);
		const result = spawnSync('/bin/bash', [script], {
			encoding: 'utf8', timeout: 10000,
			env: { ...process.env, HOME: home, PATH: bin + ':/usr/bin:/bin' },
		});
		assert.ifError(result.error);
		assert.doesNotMatch(result.stdout, /Converted settings\.json/);
		assert.ok(result.status > 0, result.stdout);
		assert.match(result.stderr, /settings\.json/);
		assert.equal(readlinkSync(settings), missing);
		assert.equal(existsSync(join(agent, 'models.json')), false);
	} finally {
		rmSync(home, { recursive: true, force: true });
	}
});

for (const existing of ['missing', 'local file', 'old link', 'linked folder']) test('setup keeps extension settings local: ' + existing, () => {
	const dir = mkdtempSync(join(tmpdir(), 'pi-setup-test-'));
	const repo = join(dir, 'repo');
	const home = join(dir, 'home');
	const bin = join(dir, 'bin');
	const agent = join(home, '.pi/agent');
	const repoFile = join(repo, 'extensions/processes.json');
	const localDir = join(agent, 'extensions');
	const localFile = join(localDir, 'processes.json');
	const template = '{"toolExposure":"codemode"}';
	try {
		for (const path of [bin, join(repo, 'extensions'), agent]) {
			mkdirSync(path, { recursive: true });
		}
		copyFileSync(script, join(repo, 'setup.sh'));
		for (const [path, content] of [
			['settings.json', '{}'], ['AGENTS.md', 'Test rules'],
			['models.json', '{}'], ['extensions/processes.json', template],
		]) writeFileSync(join(repo, path), content);
		if (existing === 'linked folder') {
			symlinkSync(join(repo, 'extensions'), localDir);
		} else if (existing !== 'missing') {
			mkdirSync(localDir);
			writeFileSync(localFile + '.bak', 'previous backup');
			if (existing === 'old link') symlinkSync(repoFile, localFile);
			else writeFileSync(localFile, '{"toolExposure":"direct"}');
		}
		for (const command of ['pi', 'git']) {
			writeFileSync(join(bin, command), '#!/bin/sh\nexit 0\n', { mode: 0o700 });
		}
		const result = spawnSync('/bin/bash', [join(repo, 'setup.sh')], {
			encoding: 'utf8', timeout: 10000,
			env: { ...process.env, HOME: home, PATH: bin + ':/usr/bin:/bin' },
		});
		assert.ifError(result.error);
		assert.equal(lstatSync(repoFile).isSymbolicLink(), false);
		assert.equal(readFileSync(repoFile, 'utf8'), template);
		if (existing === 'linked folder') {
			assert.equal(result.status, 1);
			assert.match(result.stderr, /separate.*extensions directory/);
			return;
		}
		assert.equal(result.status, 0, result.stderr);
		for (const name of ['AGENTS.md', 'skills']) {
			assert.equal(readlinkSync(join(home, '.config/pi', name)), join(repo, name));
		}
		assert.equal(lstatSync(localFile).isSymbolicLink(), false);
		assert.equal(readFileSync(localFile, 'utf8'), existing === 'local file' ? '{"toolExposure":"direct"}' : template);
		if (existing !== 'missing') assert.equal(readFileSync(localFile + '.bak', 'utf8'), 'previous backup');
		writeFileSync(localFile, '{}');
		assert.equal(readFileSync(repoFile, 'utf8'), template);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
