# Agent Guidelines

## Essentials

- Stack: TypeScript + [Astro](https://docs.astro.build) (static output), Tailwind CSS v4, Oxfmt. Package manager: pnpm.
- Pages are `.astro` files rendered to static HTML at build time. Reach for client-side JavaScript only when a page actually needs it, and prefer a small `<script>` in the component over adding a UI framework.
- There is no React (or other framework) integration and no shadcn/ui. Shared UI lives in `src/components/*.astro` (e.g. `Button.astro`). If a genuinely interactive widget needs a framework later, add one with `pnpm astro add <framework>` and hydrate only that component as an island.
- Use `@lucide/astro` for UI icons (use `Icon` suffix, e.g. `import { MenuIcon } from "@lucide/astro"`); for brand icons use `simple-icons` path data (e.g. `siGithub.path`) inside an inline `<svg>`.
- Blog posts are Markdown in `src/content/blog`, defined as a content collection in `src/content.config.ts`.
- SEO meta, canonical URLs and the site-wide JSON-LD live in `src/layouts/BaseLayout.astro`; pages pass `title`, `description` and page-level `structuredData`.
- Keep UI copy user-centered: describe outcomes and next actions concisely without exposing providers, internal states, or implementation details.
- Don't build after every little change. If `pnpm typecheck` passes, assume changes work.

## Code style

- Build the simplest thing that meets the current requirement. Add abstractions, helpers, or layers only for a concrete need, never just to rename or forward calls.
- Validate at system boundaries such as user input, external APIs, and persistence. Inside them, trust established invariants instead of guarding against hypothetical states.
- Handle edge cases in proportion to their likelihood and impact, without compromising security or data integrity.
- Infer types from their source (validation schema, function return type, etc.) instead of duplicating shapes. When a type is wrong, fix the source; avoid silencing errors with `as`.
- Default to no comments. Write one only for a non-obvious constraint, external quirk, or invariant the code can't show, and keep it to a line or two.

## Topic-specific Guidelines

- [TypeScript conventions](.agents/typescript.md) - Casting rules, prefer type inference
- [Workflow](.agents/workflow.md) - Workflow commands, validation approach
