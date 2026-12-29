import obsidianmd from 'eslint-plugin-obsidianmd';
import tseslint from 'typescript-eslint';
export default tseslint.config(
	{ ignores: ['main.js', 'node_modules', 'tools', 'eslint.config.mjs'] },
	...tseslint.configs.recommendedTypeChecked.map((c) => ({ ...c, files: ['src/**/*.ts'] })),
	...obsidianmd.configs.recommended,
	{
		files: ['src/**/*.ts'],
		languageOptions: { parser: tseslint.parser, parserOptions: { project: './tsconfig.json', tsconfigRootDir: import.meta.dirname } },
		rules: { 'obsidianmd/no-unsupported-api': 'error' },
	},
);
