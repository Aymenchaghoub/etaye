param location string
param tags object

@description('Name of the Container Apps environment, from environments.bicep.')
param environmentName string

resource containerAppsEnvironment 'Microsoft.App/managedEnvironments@2025-07-01' = {
  name: environmentName
  location: location
  tags: tags
  properties: {
    // Live system and container log streaming remain available without persistent ingestion.
    appLogsConfiguration: {
      destination: null
    }
    workloadProfiles: [
      {
        name: 'Consumption'
        workloadProfileType: 'Consumption'
      }
    ]
    zoneRedundant: false
  }
}

output resourceId string = containerAppsEnvironment.id
