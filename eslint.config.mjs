import obsidianmd from 'eslint-plugin-obsidianmd';
import tseslint from 'typescript-eslint';
export default [
	{ ignores: ['main.js', 'node_modules', 'tools', 'src/mesh.js', 'eslint.config.mjs'] },
	...obsidianmd.configs.recommended,
	{ files: ['src/**/*.js'], languageOptions: { parser: tseslint.parser, parserOptions: { project: './jsconfig.json', tsconfigRootDir: import.meta.dirname } } },
];
