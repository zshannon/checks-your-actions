import { describe, expect, test } from 'bun:test'
import { evaluate } from '../src/evaluate.ts'
import type { GitState, Workflow } from '../src/types.ts'

const basicWorkflow: Workflow = {
	fileName: 'ci.yml',
	jobs: [
		{
			id: 'test',
			runsOn: 'ubuntu-latest',
			steps: [{ uses: 'actions/checkout@v4' }, { run: 'npm test' }],
		},
	],
	name: 'CI',
	on: { push: {} },
}

const branchFilterWorkflow: Workflow = {
	fileName: 'deploy.yml',
	jobs: [{ id: 'deploy', runsOn: 'ubuntu-latest', steps: [{ run: 'npm run deploy' }] }],
	name: 'Deploy',
	on: { push: { branches: ['main', 'release/*'] } },
}

const pathsWorkflow: Workflow = {
	fileName: 'docs.yml',
	jobs: [
		{ id: 'build-docs', runsOn: 'ubuntu-latest', steps: [{ run: 'npm run build:docs' }] },
	],
	name: 'Docs',
	on: { push: { paths: ['docs/**', '*.md'] } },
}

const pathsIgnoreWorkflow: Workflow = {
	fileName: 'test.yml',
	jobs: [{ id: 'test', runsOn: 'ubuntu-latest', steps: [{ run: 'npm test' }] }],
	name: 'Test',
	on: { push: { pathsIgnore: ['docs/**', '*.md'] } },
}

const prWorkflow: Workflow = {
	fileName: 'pr.yml',
	jobs: [{ id: 'test', runsOn: 'ubuntu-latest', steps: [{ run: 'npm test' }] }],
	name: 'PR Test',
	on: { pullRequest: { branches: ['main'] } },
}

const dispatchWorkflow: Workflow = {
	fileName: 'manual.yml',
	jobs: [{ id: 'deploy', runsOn: 'ubuntu-latest', steps: [{ run: 'npm run deploy' }] }],
	name: 'Manual',
	on: { workflowDispatch: {} },
}

describe('evaluate', () => {
	test('matches workflow with no filters on push event', () => {
		const state: GitState = {
			baseBranch: 'main',
			branch: 'feature-x',
			changedFiles: ['src/index.ts'],
			event: 'push',
		}
		const result = evaluate([basicWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(1)
	})

	test('matches branch filter when branch matches', () => {
		const state: GitState = {
			baseBranch: 'main',
			branch: 'main',
			changedFiles: ['src/index.ts'],
			event: 'push',
		}
		const result = evaluate([branchFilterWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(1)
	})

	test('matches branch wildcard pattern', () => {
		const state: GitState = {
			baseBranch: 'main',
			branch: 'release/v1.0',
			changedFiles: ['src/index.ts'],
			event: 'push',
		}
		const result = evaluate([branchFilterWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(1)
	})

	test('skips workflow when branch does not match filter', () => {
		const state: GitState = {
			baseBranch: 'main',
			branch: 'feature-x',
			changedFiles: ['src/index.ts'],
			event: 'push',
		}
		const result = evaluate([branchFilterWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(0)
	})

	test('matches when changed files match paths filter', () => {
		const state: GitState = {
			baseBranch: 'main',
			branch: 'feature-x',
			changedFiles: ['docs/guide.md'],
			event: 'push',
		}
		const result = evaluate([pathsWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(1)
	})

	test('skips when no changed files match paths filter', () => {
		const state: GitState = {
			baseBranch: 'main',
			branch: 'feature-x',
			changedFiles: ['src/index.ts'],
			event: 'push',
		}
		const result = evaluate([pathsWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(0)
	})

	test('skips when ALL changed files match paths-ignore', () => {
		const state: GitState = {
			baseBranch: 'main',
			branch: 'feature-x',
			changedFiles: ['docs/guide.md', 'README.md'],
			event: 'push',
		}
		const result = evaluate([pathsIgnoreWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(0)
	})

	test('matches when some changed files do NOT match paths-ignore', () => {
		const state: GitState = {
			baseBranch: 'main',
			branch: 'feature-x',
			changedFiles: ['docs/guide.md', 'src/index.ts'],
			event: 'push',
		}
		const result = evaluate([pathsIgnoreWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(1)
	})

	test('pull_request branch filter checks baseBranch not branch', () => {
		const state: GitState = {
			baseBranch: 'main',
			branch: 'feature-x',
			changedFiles: ['src/index.ts'],
			event: 'pull_request',
		}
		const result = evaluate([prWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(1)
	})

	test('pull_request skips when baseBranch does not match', () => {
		const state: GitState = {
			baseBranch: 'develop',
			branch: 'feature-x',
			changedFiles: ['src/index.ts'],
			event: 'pull_request',
		}
		const result = evaluate([prWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(0)
	})

	test('skips workflow_dispatch unless event is workflow_dispatch', () => {
		const state: GitState = {
			baseBranch: 'main',
			branch: 'main',
			changedFiles: [],
			event: 'push',
		}
		const result = evaluate([dispatchWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(0)
	})

	test('matches workflow_dispatch when event is workflow_dispatch', () => {
		const state: GitState = {
			baseBranch: 'main',
			branch: 'main',
			changedFiles: [],
			event: 'workflow_dispatch',
		}
		const result = evaluate([dispatchWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(1)
	})

	test('skips workflow when event type has no matching trigger', () => {
		const state: GitState = {
			baseBranch: 'main',
			branch: 'feature-x',
			changedFiles: ['src/index.ts'],
			event: 'pull_request',
		}
		const result = evaluate([basicWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(0)
	})

	test('includes all jobs from matched workflow', () => {
		const multiJobWorkflow: Workflow = {
			fileName: 'multi.yml',
			jobs: [
				{ id: 'build', runsOn: 'ubuntu-latest', steps: [{ run: 'npm run build' }] },
				{
					id: 'test',
					needs: ['build'],
					runsOn: 'ubuntu-latest',
					steps: [{ run: 'npm test' }],
				},
			],
			name: 'Multi',
			on: { push: {} },
		}
		const state: GitState = {
			baseBranch: 'main',
			branch: 'feature-x',
			changedFiles: ['src/index.ts'],
			event: 'push',
		}
		const result = evaluate([multiJobWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(1)
		expect(result.matchedWorkflows[0]!.jobs).toHaveLength(2)
		expect(result.matchedWorkflows[0]!.jobs[1]!.needs).toEqual(['build'])
	})

	test('matches branches-ignore when branch is not ignored', () => {
		const branchesIgnoreWorkflow: Workflow = {
			fileName: 'ignore.yml',
			jobs: [{ id: 'test', runsOn: 'ubuntu-latest', steps: [{ run: 'npm test' }] }],
			name: 'Ignore',
			on: { push: { branchesIgnore: ['docs/*', 'dependabot/*'] } },
		}
		const state: GitState = {
			baseBranch: 'main',
			branch: 'feature-x',
			changedFiles: ['src/index.ts'],
			event: 'push',
		}
		const result = evaluate([branchesIgnoreWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(1)
	})

	test('skips branches-ignore when branch is ignored', () => {
		const branchesIgnoreWorkflow: Workflow = {
			fileName: 'ignore.yml',
			jobs: [{ id: 'test', runsOn: 'ubuntu-latest', steps: [{ run: 'npm test' }] }],
			name: 'Ignore',
			on: { push: { branchesIgnore: ['docs/*', 'dependabot/*'] } },
		}
		const state: GitState = {
			baseBranch: 'main',
			branch: 'dependabot/npm-updates',
			changedFiles: ['package.json'],
			event: 'push',
		}
		const result = evaluate([branchesIgnoreWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(0)
	})

	test('result contains git state metadata', () => {
		const state: GitState = {
			baseBranch: 'main',
			branch: 'feature-x',
			changedFiles: ['src/index.ts'],
			event: 'push',
		}
		const result = evaluate([basicWorkflow], state)
		expect(result.baseBranch).toBe('main')
		expect(result.branch).toBe('feature-x')
		expect(result.changedFiles).toEqual(['src/index.ts'])
		expect(result.event).toBe('push')
	})

	test('skips tag-only push workflow', () => {
		const tagOnlyWorkflow: Workflow = {
			fileName: 'release.yml',
			jobs: [{ id: 'publish', runsOn: 'ubuntu-latest', steps: [{ run: 'npm publish' }] }],
			name: 'Release',
			on: { push: { tags: ['v*'] } },
		}
		const state: GitState = {
			baseBranch: 'main',
			branch: 'main',
			changedFiles: ['src/index.ts'],
			event: 'push',
		}
		const result = evaluate([tagOnlyWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(0)
	})

	test('skips tags-ignore-only push workflow', () => {
		const tagsIgnoreWorkflow: Workflow = {
			fileName: 'release.yml',
			jobs: [{ id: 'publish', runsOn: 'ubuntu-latest', steps: [{ run: 'npm publish' }] }],
			name: 'Release',
			on: { push: { tagsIgnore: ['beta*'] } },
		}
		const state: GitState = {
			baseBranch: 'main',
			branch: 'main',
			changedFiles: ['src/index.ts'],
			event: 'push',
		}
		const result = evaluate([tagsIgnoreWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(0)
	})

	test('workflow with tags AND branches uses branch filter', () => {
		const mixedWorkflow: Workflow = {
			fileName: 'mixed.yml',
			jobs: [{ id: 'test', runsOn: 'ubuntu-latest', steps: [{ run: 'npm test' }] }],
			name: 'Mixed',
			on: { push: { branches: ['main'], tags: ['v*'] } },
		}
		const stateOnMain: GitState = {
			baseBranch: 'main',
			branch: 'main',
			changedFiles: ['src/index.ts'],
			event: 'push',
		}
		const stateOnFeature: GitState = {
			baseBranch: 'main',
			branch: 'feature-x',
			changedFiles: ['src/index.ts'],
			event: 'push',
		}
		expect(evaluate([mixedWorkflow], stateOnMain).matchedWorkflows).toHaveLength(1)
		expect(evaluate([mixedWorkflow], stateOnFeature).matchedWorkflows).toHaveLength(0)
	})

	test('empty changedFiles with pathsIgnore runs workflow', () => {
		const state: GitState = {
			baseBranch: 'main',
			branch: 'feature-x',
			changedFiles: [],
			event: 'push',
		}
		const result = evaluate([pathsIgnoreWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(1)
	})

	test('empty changedFiles with paths skips workflow', () => {
		const state: GitState = {
			baseBranch: 'main',
			branch: 'feature-x',
			changedFiles: [],
			event: 'push',
		}
		const result = evaluate([pathsWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(0)
	})

	test('branches and branches-ignore mutual exclusivity skips workflow', () => {
		const mutualExclusiveWorkflow: Workflow = {
			fileName: 'bad.yml',
			jobs: [{ id: 'test', runsOn: 'ubuntu-latest', steps: [{ run: 'npm test' }] }],
			name: 'Bad',
			on: { push: { branches: ['main'], branchesIgnore: ['develop'] } },
		}
		const state: GitState = {
			baseBranch: 'main',
			branch: 'main',
			changedFiles: ['src/index.ts'],
			event: 'push',
		}
		const result = evaluate([mutualExclusiveWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(0)
	})

	test('matches workflow with both push and workflow_dispatch on push event', () => {
		const dualTriggerWorkflow: Workflow = {
			fileName: 'dual.yml',
			jobs: [{ id: 'test', runsOn: 'ubuntu-latest', steps: [{ run: 'npm test' }] }],
			name: 'Dual',
			on: { push: { branches: ['main'] }, workflowDispatch: {} },
		}
		const state: GitState = {
			baseBranch: 'main',
			branch: 'main',
			changedFiles: ['src/index.ts'],
			event: 'push',
		}
		const result = evaluate([dualTriggerWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(1)
	})

	test('matches workflow with both push and workflow_dispatch on dispatch event', () => {
		const dualTriggerWorkflow: Workflow = {
			fileName: 'dual.yml',
			jobs: [{ id: 'test', runsOn: 'ubuntu-latest', steps: [{ run: 'npm test' }] }],
			name: 'Dual',
			on: { push: { branches: ['main'] }, workflowDispatch: {} },
		}
		const state: GitState = {
			baseBranch: 'main',
			branch: 'main',
			changedFiles: [],
			event: 'workflow_dispatch',
		}
		const result = evaluate([dualTriggerWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(1)
	})

	test('paths and paths-ignore mutual exclusivity skips workflow', () => {
		const mutualExclusiveWorkflow: Workflow = {
			fileName: 'bad.yml',
			jobs: [{ id: 'test', runsOn: 'ubuntu-latest', steps: [{ run: 'npm test' }] }],
			name: 'Bad',
			on: { push: { paths: ['src/**'], pathsIgnore: ['docs/**'] } },
		}
		const state: GitState = {
			baseBranch: 'main',
			branch: 'feature-x',
			changedFiles: ['src/index.ts'],
			event: 'push',
		}
		const result = evaluate([mutualExclusiveWorkflow], state)
		expect(result.matchedWorkflows).toHaveLength(0)
	})
})

describe('ordered include filters', () => {
	for (const { changedFiles, expected, name, patterns } of [
		{
			changedFiles: ['docs/README.md'],
			expected: 0,
			name: 'does not include unrelated files through a negative pattern',
			patterns: ['src/**', '!src/generated/**'],
		},
		{
			changedFiles: ['src/generated/file.ts'],
			expected: 0,
			name: 'excludes an earlier positive match',
			patterns: ['src/**', '!src/generated/**'],
		},
		{
			changedFiles: ['src/file.ts'],
			expected: 1,
			name: 'retains a real positive match',
			patterns: ['src/**', '!src/generated/**'],
		},
		{
			changedFiles: ['src/generated/file.ts', 'docs/README.md'],
			expected: 0,
			name: 'skips when every file is excluded or unrelated',
			patterns: ['src/**', '!src/generated/**'],
		},
		{
			changedFiles: ['src/generated/file.ts', 'src/file.ts'],
			expected: 1,
			name: 'runs when one file remains included',
			patterns: ['src/**', '!src/generated/**'],
		},
		{
			changedFiles: ['src/generated/keep.ts'],
			expected: 1,
			name: 'allows a later positive pattern to reinclude',
			patterns: ['src/**', '!src/generated/**', 'src/generated/keep.ts'],
		},
		{
			changedFiles: ['src/generated/keep.ts'],
			expected: 0,
			name: 'honors the last matching exclusion',
			patterns: [
				'src/**',
				'!src/generated/**',
				'src/generated/keep.ts',
				'!src/generated/keep.ts',
			],
		},
		{
			changedFiles: ['src/file.ts'],
			expected: 1,
			name: 'ignores exclusions that do not match the file',
			patterns: ['src/**', '!docs/**'],
		},
		{
			changedFiles: ['!important/file.ts'],
			expected: 1,
			name: 'preserves an escaped literal exclamation mark',
			patterns: ['\\!important/**'],
		},
	]) {
		test(`paths ${name}`, () => {
			const workflow: Workflow = {
				...basicWorkflow,
				on: { pullRequest: { paths: patterns } },
			}
			const state: GitState = {
				baseBranch: 'main',
				branch: 'feature-x',
				changedFiles,
				event: 'pull_request',
			}
			expect(evaluate([workflow], state).matchedWorkflows).toHaveLength(expected)
		})
	}

	for (const { baseBranch, branch, event, expected, name, patterns } of [
		{
			baseBranch: 'main',
			branch: 'feature-x',
			event: 'push' as const,
			expected: 0,
			name: 'does not include unrelated branches through a negative pattern',
			patterns: ['main', 'releases/**', '!releases/**-alpha'],
		},
		{
			baseBranch: 'main',
			branch: 'releases/10-alpha',
			event: 'push' as const,
			expected: 0,
			name: 'excludes an earlier positive branch match',
			patterns: ['releases/**', '!releases/**-alpha'],
		},
		{
			baseBranch: 'main',
			branch: 'releases/10',
			event: 'push' as const,
			expected: 1,
			name: 'retains an included release branch',
			patterns: ['releases/**', '!releases/**-alpha'],
		},
		{
			baseBranch: 'main',
			branch: 'releases/approved-alpha',
			event: 'push' as const,
			expected: 1,
			name: 'allows branch re-inclusion',
			patterns: ['releases/**', '!releases/**-alpha', 'releases/approved-alpha'],
		},
		{
			baseBranch: 'releases/10-alpha',
			branch: 'feature-x',
			event: 'pull_request' as const,
			expected: 0,
			name: 'applies ordered branch filters to the PR base',
			patterns: ['releases/**', '!releases/**-alpha'],
		},
	]) {
		test(`branches ${name}`, () => {
			const workflow: Workflow = {
				...basicWorkflow,
				on: { pullRequest: { branches: patterns }, push: { branches: patterns } },
			}
			const state: GitState = { baseBranch, branch, changedFiles: ['src/file.ts'], event }
			expect(evaluate([workflow], state).matchedWorkflows).toHaveLength(expected)
		})
	}
})
