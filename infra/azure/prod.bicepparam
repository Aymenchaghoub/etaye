using './foundation.bicep'

// Prod is a skeleton (UD-107, ADR-016): the keys mirror staging.bicepparam and only the values differ.
// The template refuses this file until an activation story for prod widens the `@allowed` list of
// `environmentName`; tools/run_bicep_check.sh asserts that refusal so the skeleton cannot be deployed by accident.
param environmentName = 'prod'
param location = 'belgiumcentral'
