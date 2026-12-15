import { expect } from 'chai'
import { App, TerraformStack, Testing } from 'cdktn'
import { BoosterConfig } from '@boostercloud/framework-types'
import {
  cosmosdbAccount,
  cosmosdbSqlDatabase,
  cosmosdbSqlRoleAssignment,
  dataAzurermUserAssignedIdentity,
  resourceGroup,
} from '@cdktn/provider-azurerm'
import { AzurermProvider } from '@cdktn/provider-azurerm/lib/provider'
import { TerraformContainers } from '../../../src/infrastructure/synth/terraform-containers'
import { TerraformFunctionApp } from '../../../src/infrastructure/synth/terraform-function-app'
import { ApplicationSynthStack } from '../../../src/infrastructure/types/application-synth-stack'

describe('Cosmos identity synthesis', () => {
  it('synthesizes identity, native role, and /id lease resources', () => {
    const app = new App()
    const terraformStack = new TerraformStack(app, 'cosmosIdentity')
    const provider = new AzurermProvider(terraformStack, 'provider', {
      features: [{}],
      subscriptionId: 'subscription',
    })
    const group = new resourceGroup.ResourceGroup(terraformStack, 'group', {
      name: 'test-rg',
      location: 'East US',
      provider,
    })
    const account = new cosmosdbAccount.CosmosdbAccount(terraformStack, 'account', {
      name: 'test-account',
      location: 'East US',
      resourceGroupName: group.name,
      offerType: 'Standard',
      kind: 'GlobalDocumentDB',
      consistencyPolicy: { consistencyLevel: 'Session' },
      geoLocation: [{ location: 'East US', failoverPriority: 0 }],
      provider,
    })
    const database = new cosmosdbSqlDatabase.CosmosdbSqlDatabase(terraformStack, 'database', {
      name: 'test-db',
      resourceGroupName: group.name,
      accountName: account.name,
      provider,
    })
    const userIdentity = new dataAzurermUserAssignedIdentity.DataAzurermUserAssignedIdentity(
      terraformStack,
      'identity',
      {
        name: 'identity',
        resourceGroupName: 'identity-rg',
        provider,
      }
    )
    const config = new BoosterConfig('test')
    config.appName = 'test'
    config.azureConfiguration.cosmos.authentication = {
      type: 'managedIdentity',
      identity: { type: 'userAssigned', name: 'identity', resourceGroupName: 'identity-rg' },
    }
    config.readModels.Order = {} as never
    const stack = {
      terraformStack,
      azureProvider: provider,
      appPrefix: 'test',
      resourceGroupName: 'test-rg',
      functionAppName: 'test-func',
      streamFunctionAppName: 'test-stream',
      domainNameLabel: 'test',
      eventHubName: 'events',
      webPubSubHubName: 'booster',
      resourceGroup: group,
      cosmosdbDatabase: account,
      cosmosdbSqlDatabase: database,
      cosmosUserAssignedIdentity: userIdentity,
      cosmosManagedIdentityEnabled: true,
    } as ApplicationSynthStack

    const containers = TerraformContainers.build(stack, config)
    TerraformFunctionApp.build(
      stack,
      { id: 'plan' } as any,
      { name: 'storage', primaryAccessKey: 'key' } as any,
      'func',
      'test-func',
      undefined,
      undefined,
      true
    )
    new cosmosdbSqlRoleAssignment.CosmosdbSqlRoleAssignment(terraformStack, 'role', {
      accountName: account.name,
      resourceGroupName: group.name,
      principalId: userIdentity.principalId,
      roleDefinitionId: `${account.id}/sqlRoleDefinitions/00000000-0000-0000-0000-000000000002`,
      scope: account.id,
      provider,
    })

    expect(containers).to.have.length(7)
    const synthesized = JSON.parse(Testing.synth(terraformStack) as unknown as string) as Record<string, unknown>
    const synthesizedText = JSON.stringify(synthesized)
    expect(synthesizedText).to.contain('UserAssigned')
    expect(synthesizedText).to.contain('leases')
    expect(synthesizedText).to.contain('leases-Order')
    expect(synthesizedText).to.contain('/id')
    expect(synthesizedText).to.contain('azurerm_cosmosdb_sql_role_assignment')
    expect(synthesizedText).to.contain('azurerm_cosmosdb_sql_container')
  })
})
