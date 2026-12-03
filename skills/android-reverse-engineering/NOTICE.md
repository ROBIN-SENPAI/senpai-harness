# Third-party skill: android-reverse-engineering

This skill is copied from **android-reverse-engineering-claude-skill** by incogbyte
https://github.com/incogbyte/android-reverse-engineering-claude-skill,
commit 68ba6ced8ef38ee1bba7899c1b44cb74578351f0.
The upstream repository's `LICENSE` file (see `LICENSE` in this folder) places the
code in the public domain (Unlicense); its own plugin manifest separately states
Apache-2.0 — both permit this redistribution.

Only the skill content itself is included (`SKILL.md`, `references/`, `scripts/`),
taken from the upstream plugin's `plugins/android-reverse-engineering/skills/
android-reverse-engineering/` directory and flattened to this folder's root. The
plugin wrapper (`.claude-plugin/plugin.json`) and its slash-command definition
(`commands/decompile.md`) are not included, since this harness loads skills
directly rather than through that plugin format.
