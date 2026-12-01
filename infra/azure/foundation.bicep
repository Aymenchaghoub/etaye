targetScope = 'subscription'

import { environments } from './environments.bicep'

@description('Environment to deploy. Only staging is deployable until an activation story widens the list (UD-111 P1).')
@allowed([
  'staging'
])
param environmentName string = 'staging'

@description('Azure region permitted by the subscription policy and confirmed to have Consumption quota.')
@allowed([
  'germanywestcentral'
  'norwayeast'
  'belgiumcentral'
  'polandcentral'
  'italynorth'
])
param location string

var names = environments[environmentName]

var tags = {
  Project: 'etaye'
  Environment: names.tag
  Purpose: 'synthetic-portfolio'
  ManagedBy: 'infrastructure-as-code'
}

resource environmentGroup 'Microsoft.Resources/resourceGroups@2025-04-01' = {
  name: names.resourceGroup
  location: location
  tags: tags
}

module containerAppsEnvironment './environment.bicep' = {
  name: names.deployment
  scope: environmentGroup
  params: {
    location: location
    tags: tags
    environmentName: names.containerAppsEnvironment
  }
}

output environmentResourceId string = containerAppsEnvironment.outputs.resourceId
