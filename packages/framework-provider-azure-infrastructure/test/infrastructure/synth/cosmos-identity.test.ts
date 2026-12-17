import { expect } from 'chai'
import { App, TerraformStack, Testing } from 'cdktn'
import { BoosterConfig } from '@boostercloud/framework-types'
import {
  cosmosdbAccount,
  cosmosdbSqlDatabase,
  dataAzurermUserAssignedIdentity,
  resourceGroup,
} from '@cdktn/provider-azurerm'
import { AzurermProvider } from '@cdktn/provider-azurerm/lib/provider'
import { TerraformContainers } from '../../../src/infrastructure/synth/terraform-containers'
import { TerraformFunctionApp } from '../../../src/infrastructure/synth/terraform-function-app'
import { TerraformFunctionAppSettings } from '../../../src/infrastructure/synth/terraform-function-app-settings'
import {
  COSMOS_DATA_CONTRIBUTOR_ROLE_ID,
  TerraformCosmosRoleAssignments,
} from '../../../src/infrastructure/synth/terraform-cosmos-role-assignments'
import { ApplicationSynthStack } from '../../../src/infrastructure/types/application-synth-stack'

type Synthesized = { resource?: Record<string, Record<string, any>> }

function buildStack(withUserAssignedIdentity: boolean): ApplicationSynthStack {
  const app = new App()
  const terraformStack = new TerraformStack(app, 'cosmosIdentity')
  const provider = new AzurermProvider(terraformStack, 'provider', { features: [{}], subscriptionId: 'subscription' })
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
  const userIdentity = withUserAssignedIdentity
    ? new dataAzurermUserAssignedIdentity.DataAzurermUserAssignedIdentity(terraformStack, 'identity', {
        name: 'identity',
        resourceGroupName: 'identity-rg',
        provider,
      })
    : undefined
  return {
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
}

function buildFunctionApp(stack: ApplicationSynthStack, suffix: string, name: string) {
  return TerraformFunctionApp.build(
    stack,
    { id: 'plan' } as any,
    { name: 'storage', primaryAccessKey: 'key' } as any,
    suffix,
    name,
    undefined,
    undefined,
    true
  )
}

function identityConfig(userAssigned: boolean): BoosterConfig {
  const config = new BoosterConfig('test')
  config.appName = 'test'
  config.azureConfiguration.cosmos.authentication = userAssigned
    ? {
        type: 'managedIdentity',
        identity: { type: 'userAssigned', name: 'identity', resourceGroupName: 'identity-rg' },
      }
    : { type: 'managedIdentity' }
  config.readModels.Order = {} as never
  return config
}

function synth(stack: ApplicationSynthStack): Synthesized {
  return JSON.parse(Testing.synth(stack.terraformStack) as unknown as string)
}

describe('Cosmos identity synthesis', () => {
  it('provisions a single /id leases container for identity mode', () => {
    const stack = buildStack(false)
    const containers = TerraformContainers.build(stack, identityConfig(false))
    const sqlContainers = Object.values(synth(stack).resource?.azurerm_cosmosdb_sql_container ?? {})
    const leases = sqlContainers.filter((container) => String(container.name).startsWith('leases'))

    expect(containers).to.have.length(6)
    expect(leases).to.have.length(1)
    expect(leases[0].name).to.equal('leases')
    expect(leases[0].partition_key_paths).to.deep.equal(['/id'])
  })

  it('grants the data contributor role to each system-assigned function app identity', () => {
    const stack = buildStack(false)
    stack.functionApp = buildFunctionApp(stack, 'func', 'test-func')
    stack.eventConsumerFunctionApp = buildFunctionApp(stack, 'fhub', 'test-stream')

    const assignments = TerraformCosmosRoleAssignments.build(stack)
    const resources = synth(stack).resource ?? {}
    const synthesizedAssignments = Object.values(resources.azurerm_cosmosdb_sql_role_assignment ?? {})

    expect(assignments).to.have.length(2)
    for (const app of Object.values(resources.azurerm_windows_function_app ?? {})) {
      expect(app.identity).to.deep.equal({ type: 'SystemAssigned' })
    }
    const principals = synthesizedAssignments.map((assignment) => assignment.principal_id)
    expect(principals.some((principal) => String(principal).includes('azurerm_windows_function_app.testfunc.'))).to.equal(true)
    expect(principals.some((principal) => String(principal).includes('azurerm_windows_function_app.testfhub.'))).to.equal(true)
    for (const assignment of synthesizedAssignments) {
      expect(assignment.role_definition_id).to.contain(`/sqlRoleDefinitions/${COSMOS_DATA_CONTRIBUTOR_ROLE_ID}`)
      expect(assignment.scope).to.equal(
        '${azurerm_cosmosdb_account.account.id}/dbs/${azurerm_cosmosdb_sql_database.database.name}'
      )
    }
    expect(resources).not.to.have.property('azurerm_role_assignment')
  })

  it('grants the role once to a user-assigned identity and attaches it to the function app', () => {
    const stack = buildStack(true)
    stack.functionApp = buildFunctionApp(stack, 'func', 'test-func')
    stack.eventConsumerFunctionApp = buildFunctionApp(stack, 'fhub', 'test-stream')

    const assignments = TerraformCosmosRoleAssignments.build(stack)
    const resources = synth(stack).resource ?? {}
    const functionApps = Object.values(resources.azurerm_windows_function_app ?? {})
    const [assignment] = Object.values(resources.azurerm_cosmosdb_sql_role_assignment ?? {})

    expect(assignments).to.have.length(1)
    expect(functionApps).to.have.length(2)
    for (const functionApp of functionApps) {
      expect(functionApp.identity.type).to.equal('UserAssigned')
      expect(functionApp.identity.identity_ids).to.have.length(1)
      expect(String(functionApp.identity.identity_ids[0])).to.contain('data.azurerm_user_assigned_identity.identity.id')
    }
    expect(String(assignment.principal_id)).to.contain('data.azurerm_user_assigned_identity.identity.principal_id')
    expect(assignment.scope).to.equal(
      '${azurerm_cosmosdb_account.account.id}/dbs/${azurerm_cosmosdb_sql_database.database.name}'
    )
  })

  it('requires an application database rather than falling back to account-wide access', () => {
    const stack = buildStack(false)
    stack.cosmosdbSqlDatabase = undefined
    expect(() => TerraformCosmosRoleAssignments.build(stack)).to.throw('Undefined cosmosdbSqlDatabase')
  })

  describe('function app settings', () => {
    // Plain values instead of Terraform resources: every attribute read on a resource yields a fresh token
    const storage = { primaryConnectionString: 'storage-connection' } as any
    const endpoint = 'https://test-account.documents.azure.com:443/'
    const settingsStack = (clientId?: string): ApplicationSynthStack =>
      ({
        appPrefix: 'test',
        domainNameLabel: 'test',
        cosmosdbDatabase: { name: 'test-account', endpoint, primaryKey: 'primary-key' },
        ...(clientId && { cosmosUserAssignedIdentity: { clientId } }),
      } as unknown as ApplicationSynthStack)

    it('replaces the Cosmos connection string with identity settings', () => {
      const config = identityConfig(false)
      config.env.COSMOSDB_CONNECTION_STRING = 'AccountEndpoint=https://x/;AccountKey=secret;'

      const settings = TerraformFunctionAppSettings.build(settingsStack(), config, storage, 'func')

      expect(settings).not.to.have.property('COSMOSDB_CONNECTION_STRING')
      expect(settings).to.include({
        COSMOSDB_ENDPOINT: endpoint,
        COSMOSDB_CREDENTIAL_TYPE: 'managedIdentity',
        COSMOSDB_IDENTITY__accountEndpoint: endpoint,
        COSMOSDB_IDENTITY__credential: 'managedidentity',
      })
      expect(settings).not.to.have.property('COSMOSDB_IDENTITY__clientId')
      expect(settings).not.to.have.property('COSMOSDB_MANAGED_IDENTITY_CLIENT_ID')
    })

    it('adds the client id for a user-assigned identity', () => {
      const settings = TerraformFunctionAppSettings.build(settingsStack('client-id'), identityConfig(true), storage, 'func')

      expect(settings).to.include({
        COSMOSDB_IDENTITY__clientId: 'client-id',
        COSMOSDB_MANAGED_IDENTITY_CLIENT_ID: 'client-id',
      })
    })

    for (const userAssigned of [false, true]) {
      for (const app of ['func', 'fhub']) {
        it(`never reads or emits Cosmos secrets for ${app} with ${userAssigned ? 'user' : 'system'} identity`, () => {
          const stack = settingsStack(userAssigned ? 'client-id' : undefined)
          Object.defineProperty(stack.cosmosdbDatabase, 'primaryKey', {
            get: () => {
              throw new Error('Identity settings must not read the Cosmos key')
            },
          })
          const config = identityConfig(userAssigned)
          config.env.COSMOSDB_CONNECTION_STRING = '@Microsoft.KeyVault(SecretUri=https://example/cosmos-key)'
          const settings = TerraformFunctionAppSettings.build(stack, config, storage, app)
          expect(settings).not.to.have.property('COSMOSDB_CONNECTION_STRING')
          expect(settings.COSMOSDB_ENDPOINT).to.equal(endpoint)
          expect(settings.COSMOSDB_MANAGED_IDENTITY_CLIENT_ID).to.equal(userAssigned ? 'client-id' : undefined)
          expect(settings.COSMOSDB_IDENTITY__clientId).to.equal(userAssigned ? 'client-id' : undefined)
          expect(JSON.stringify(settings)).not.to.contain('cosmos-key')
          expect(JSON.stringify(settings)).not.to.contain('AccountKey=')
        })
      }
    }

    it('keeps the connection string in the default mode', () => {
      const settings = TerraformFunctionAppSettings.build(settingsStack(), new BoosterConfig('test'), storage, 'func')

      expect(settings.COSMOSDB_CONNECTION_STRING).to.equal(
        'AccountEndpoint=https://test-account.documents.azure.com:443/;AccountKey=primary-key;'
      )
      expect(settings).not.to.have.property('COSMOSDB_ENDPOINT')
      expect(settings).not.to.have.property('COSMOSDB_IDENTITY__accountEndpoint')
    })
  })
})
