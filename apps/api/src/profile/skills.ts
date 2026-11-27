// The skill dictionary: one name per skill, and the ways people write it.
// It is for typing (suggestions, one entry for React and React.js so the
// profile has no duplicates) and for the score without AI (M5), which looks
// for these names in a posting. A skill not in it is kept as typed. The AI
// assessment (M7) matches a posting's skills to mine itself
// (docs/decisions/006-skill-matching.md), so the list needn't be complete.
const DICTIONARY: [name: string, ...aliases: string[]][] = [
  // Languages
  ['TypeScript', 'TS'],
  ['JavaScript', 'JS', 'ECMAScript', 'ES6'],
  ['Python', 'Py'],
  ['Go', 'Golang'],
  ['Java'],
  ['Kotlin'],
  ['Swift'],
  ['Rust'],
  ['C#', 'CSharp', 'C Sharp'],
  ['C++', 'CPP'],
  ['Ruby'],
  ['PHP'],
  ['Scala'],
  ['SQL'],
  ['HTML', 'HTML5'],
  ['CSS', 'CSS3'],
  ['Sass', 'SCSS'],
  ['Bash', 'Shell', 'Shell scripting'],
  // Frontend
  ['React', 'React.js', 'ReactJS'],
  ['Next.js', 'NextJS', 'Next'],
  ['Angular', 'Angular 2+', 'AngularJS'],
  ['Vue', 'Vue.js', 'VueJS'],
  ['Svelte', 'SvelteKit'],
  ['RxJS', 'Reactive Extensions'],
  ['Redux', 'Redux Toolkit'],
  ['TanStack Query', 'React Query'],
  ['Tailwind CSS', 'Tailwind', 'TailwindCSS'],
  ['Vite'],
  ['Webpack'],
  ['Storybook'],
  ['Web Components'],
  ['Accessibility', 'a11y', 'WCAG'],
  ['React Native'],
  // Backend
  ['Node.js', 'Node', 'NodeJS'],
  ['NestJS', 'Nest', 'Nest.js'],
  ['Express', 'Express.js', 'ExpressJS'],
  ['FastAPI'],
  ['Django'],
  ['Flask'],
  ['Spring', 'Spring Boot'],
  ['GraphQL'],
  ['REST', 'REST API', 'RESTful'],
  ['gRPC'],
  ['WebSockets', 'WebSocket'],
  ['Microservices'],
  // Data
  ['PostgreSQL', 'Postgres', 'PSQL'],
  ['MySQL'],
  ['MongoDB', 'Mongo'],
  ['Redis'],
  ['Elasticsearch', 'Elastic Search', 'OpenSearch'],
  ['Kafka', 'Apache Kafka'],
  ['RabbitMQ'],
  ['Snowflake'],
  ['BigQuery'],
  ['dbt'],
  ['Spark', 'Apache Spark', 'PySpark'],
  ['Pandas'],
  ['Drizzle', 'Drizzle ORM'],
  ['Prisma'],
  // AI
  ['LLM apps', 'LLM', 'LLMs', 'LLM app integration', 'Large language models'],
  ['RAG', 'Retrieval-augmented generation'],
  ['Prompt engineering', 'Prompting'],
  ['LangChain'],
  ['LlamaIndex'],
  ['OpenAI API', 'OpenAI'],
  ['Anthropic API', 'Claude API'],
  ['Embeddings', 'Vector search', 'Vector databases'],
  ['pgvector'],
  ['Evals', 'LLM evaluation', 'Evaluation'],
  ['AI agents', 'Agents', 'Agentic workflows'],
  ['MCP', 'Model Context Protocol'],
  ['Machine learning', 'ML'],
  ['PyTorch'],
  ['TensorFlow'],
  // Cloud and ops
  ['AWS', 'Amazon Web Services'],
  ['GCP', 'Google Cloud', 'Google Cloud Platform'],
  ['Azure', 'Microsoft Azure'],
  ['Docker', 'Containers'],
  ['Kubernetes', 'K8s'],
  ['Terraform'],
  ['CI/CD', 'CI', 'Continuous integration', 'GitHub Actions'],
  ['Linux'],
  ['Observability', 'Monitoring', 'OpenTelemetry'],
  ['Serverless', 'AWS Lambda', 'Lambda'],
  // Testing and practice
  ['Playwright'],
  ['Cypress'],
  ['Jest'],
  ['Vitest'],
  ['Testing', 'Unit testing', 'Automated testing'],
  ['Performance', 'Web performance'],
  ['Security', 'Application security', 'AppSec'],
  ['System design', 'Architecture', 'Software architecture'],
  ['Monorepo', 'Monorepos', 'Nx', 'Turborepo'],
  ['Git'],
  ['Agile', 'Scrum', 'Kanban'],
  // People
  ['Leadership', 'Team leadership', 'Tech lead', 'Technical leadership'],
  ['Mentoring', 'Coaching'],
  ['Hiring', 'Interviewing', 'Recruiting'],
  [
    'Customer-facing',
    'Client-facing',
    'Customer facing',
    'Stakeholder management',
  ],
  ['Product thinking', 'Product sense'],
  ['Technical writing', 'Documentation'],
  ['Integrations', 'API integrations', 'Systems integration'],
];

// "React.js", "react js", "ReactJS" → "reactjs": case, spaces, dots,
// hyphens and underscores don't make another skill. # and + do (C#, C++).
export const skillKey = (text: string) =>
  text.toLowerCase().replace(/[\s.\-_/]+/g, '');

const byKey = new Map<string, string>();
for (const [name, ...aliases] of DICTIONARY) {
  for (const spelling of [name, ...aliases])
    byKey.set(skillKey(spelling), name);
}

// The dictionary name of a skill, or the skill as typed (trimmed, single
// spaces) when the dictionary doesn't know it
export function normalizeSkill(text: string): string {
  const trimmed = text.trim().replace(/\s+/g, ' ');
  return byKey.get(skillKey(trimmed)) ?? trimmed;
}

// For the web app's suggestions and its own "already in your skills" check
export const SKILL_DICTIONARY = DICTIONARY.map(([name, ...aliases]) => ({
  name,
  aliases,
}));
