import picomatch from 'picomatch'
import type {
	EvaluationResult,
	GitState,
	MatchedWorkflow,
	Workflow,
	WorkflowTrigger,
} from './types.ts'
import { predictJobs } from './job-prediction.ts'

function matchesBranch(branch: string, trigger: WorkflowTrigger): boolean {
	if (trigger.branches && trigger.branchesIgnore) {
		console.warn('Warning: branches and branches-ignore are mutually exclusive, skipping')
		return false
	}
	if (trigger.branches) {
		return matchesPatterns(trigger.branches, branch)
	}
	if (trigger.branchesIgnore) {
		return !trigger.branchesIgnore.some(pattern =>
			picomatch.isMatch(branch, pattern, { dot: true })
		)
	}
	return true
}

function matchesPaths(changedFiles: string[], trigger: WorkflowTrigger): boolean {
	if (trigger.paths && trigger.pathsIgnore) {
		console.warn('Warning: paths and paths-ignore are mutually exclusive, skipping')
		return false
	}
	if (trigger.paths) {
		const patterns = trigger.paths
		return changedFiles.some(file => matchesPatterns(patterns, file))
	}
	if (trigger.pathsIgnore) {
		if (changedFiles.length === 0) {
			return true
		}
		const allIgnored = changedFiles.every(file =>
			trigger.pathsIgnore!.some(pattern =>
				picomatch.isMatch(file, pattern, { dot: true })
			)
		)
		return !allIgnored
	}
	return true
}

function matchesTrigger(workflow: Workflow, state: GitState): boolean {
	if (state.event === 'workflow_dispatch') {
		return workflow.on.workflowDispatch !== undefined
	}
	const trigger = state.event === 'push' ? workflow.on.push : workflow.on.pullRequest
	if (!trigger) {
		return false
	}
	// Skip tag-only push workflows (we don't evaluate tag triggers)
	if (state.event === 'push') {
		const hasTagFilter = trigger.tags || trigger.tagsIgnore
		const hasBranchOrPathFilter =
			trigger.branches || trigger.branchesIgnore || trigger.paths || trigger.pathsIgnore
		if (hasTagFilter && !hasBranchOrPathFilter) {
			console.warn(`Warning: ${workflow.fileName} has tag-only push trigger, skipping`)
			return false
		}
	}
	// For push: check head branch. For pull_request: check base branch.
	const branchToCheck = state.event === 'push' ? state.branch : state.baseBranch
	if (!matchesBranch(branchToCheck, trigger)) {
		return false
	}
	if (!matchesPaths(state.changedFiles, trigger)) {
		return false
	}
	return true
}

export function evaluate(workflows: Workflow[], state: GitState): EvaluationResult {
	const matchedWorkflows: MatchedWorkflow[] = []
	for (const workflow of workflows) {
		if (!matchesTrigger(workflow, state)) {
			continue
		}
		const jobs = predictJobs(workflow.jobs, state)
		matchedWorkflows.push({ fileName: workflow.fileName, jobs, name: workflow.name })
	}
	return {
		baseBranch: state.baseBranch,
		branch: state.branch,
		changedFiles: state.changedFiles,
		event: state.event,
		matchedWorkflows,
	}
}

function matchesPatterns(patterns: string[], value: string): boolean {
	let included = false
	for (const pattern of patterns) {
		const excluded = pattern.startsWith('!')
		if (
			picomatch.isMatch(value, excluded ? pattern.slice(1) : pattern, {
				dot: true,
				nonegate: true,
			})
		) {
			included = !excluded
		}
	}
	return included
}
