// One home for every name that differs between environments (UD-111 P1, ADR-016).
// Staging keeps the names of the former demo, because Azure cannot rename a resource group or a Container App:
// a different name would recreate the resource. Prod is a skeleton: its names exist so the parameterization is
// proven for two environments, and no template deploys them: the `@allowed` list of `environmentName` in
// foundation.bicep and app.bicep holds only `staging` until an activation story for prod widens it.

@export()
var environments = {
  staging: {
    tag: 'staging'
    resourceGroup: 'rg-etaye-demo'
    deployment: 'etaye-demo-environment'
    containerAppsEnvironment: 'cae-etaye-demo'
    containerApp: 'ca-etaye-demo'
    database: 'etaye_demo_cloud'
    operatorRule: 'demo-operator'
  }
  prod: {
    tag: 'prod'
    resourceGroup: 'rg-etaye-prod'
    deployment: 'etaye-prod-environment'
    containerAppsEnvironment: 'cae-etaye-prod'
    containerApp: 'ca-etaye-prod'
    database: 'etaye_prod_cloud'
    operatorRule: 'prod-operator'
  }
}
