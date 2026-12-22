import { configuration } from '../infrastructure/helper/params'
import { getCosmosConnectionStrings, getResourceGroup } from '../infrastructure/helper/az-cli-helper'
import { ResourceGroup } from '../infrastructure/types/resource-group'
import { AzureCounters } from './azure-counters'
import { AzureQueries } from './azure-queries'
import { CosmosClient } from '@azure/cosmos'
import { DefaultAzureCredential } from '@azure/identity'
import { getCosmosEndpoint } from './cosmos-endpoint'

export interface AzureTestHelperOptions {
  cosmosAuth?: string
  cosmosEndpoint?: string
  observerClientId?: string
}

interface ApplicationOutputs {
  graphqlURL: string
  websocketURL: string
  healthURL: string
}

export class AzureTestHelper {
  private constructor(
    readonly outputs: ApplicationOutputs,
    readonly counters: AzureCounters,
    readonly queries: AzureQueries
  ) {}

  public static async checkResourceGroup(applicationName: string, environmentName: string): Promise<ResourceGroup> {
    return getResourceGroup(applicationName, environmentName)
  }

  public static async build(
    appName: string,
    environmentName: string,
    options: AzureTestHelperOptions = {}
  ): Promise<AzureTestHelper> {
    const mode = options.cosmosAuth ?? 'connectionString'
    if (mode !== 'connectionString' && mode !== 'managedIdentity') {
      throw new Error('Invalid Cosmos authentication mode: expected connectionString or managedIdentity')
    }
    if (
      mode === 'connectionString' &&
      (options.cosmosEndpoint !== undefined || options.observerClientId !== undefined)
    ) {
      throw new Error('Cosmos endpoint and observer client ID require managedIdentity authentication')
    }
    if (options.observerClientId !== undefined && !options.observerClientId.trim()) {
      throw new Error('Cosmos observer client ID must not be empty')
    }
    this.ensureAzureConfiguration(mode === 'connectionString')
    const resourceGroup = await this.checkResourceGroup(appName, environmentName)
    const cosmosClient =
      mode === 'managedIdentity'
        ? new CosmosClient({
            endpoint: await getCosmosEndpoint(resourceGroup.name, options.cosmosEndpoint),
            // This is the test runner's credential, not the deployed application's identity.
            aadCredentials: new DefaultAzureCredential(
              options.observerClientId ? { managedIdentityClientId: options.observerClientId.trim() } : {}
            ),
          })
        : new CosmosClient(await this.getCosmosConnection(appName, environmentName))

    return new AzureTestHelper(
      {
        graphqlURL: await this.graphqlURL(resourceGroup),
        websocketURL: await this.websocketURL(resourceGroup, 'booster'),
        healthURL: await this.healthURL(resourceGroup),
      },
      new AzureCounters(appName, cosmosClient),
      new AzureQueries(appName, cosmosClient)
    )
  }

  public static ensureAzureConfiguration(requireDeploymentCredentials = true): void {
    console.log('Checking Azure configuration...')
    if (
      requireDeploymentCredentials &&
      (!configuration.appId || !configuration.tenantId || !configuration.secret || !configuration.subscriptionId)
    ) {
      throw new Error(
        'Azure credentials were not properly loaded and are required to run the integration tests. ' +
          'Check AZURE_APP_ID, AZURE_TENANT_ID, AZURE_SECRET, and AZURE_SUBSCRIPTION_ID.'
      )
    }
    if (!configuration.region) {
      throw new Error('Azure region was not properly loaded and is required to run the integration tests. ')
    } else {
      console.log('Azure Region set to ' + configuration.region)
    }
  }

  private static async getCosmosConnection(appName: string, environmentName: string): Promise<string> {
    const connectionDetails = await getCosmosConnectionStrings(appName, environmentName)
    const mainDbConnection = connectionDetails.connectionStrings[0]
    if (!mainDbConnection) {
      throw new Error('Unable to get cosmos connection details from current resource group')
    }
    return mainDbConnection.connectionString
  }

  public static async graphqlURL(resourceGroup: ResourceGroup): Promise<string> {
    const environment = process.env.BOOSTER_ENV ?? 'DEFAULT'
    const region = this.getRegion()
    const url = `http://${resourceGroup.name}apis.${region}.cloudapp.azure.com/${environment}/graphql`
    console.log(`service Url: ${url}`)
    return url
  }

  public static async healthURL(resourceGroup: ResourceGroup): Promise<string> {
    const environment = process.env.BOOSTER_ENV ?? 'azure'
    const region = this.getRegion()
    return `http://${resourceGroup.name}apis.${region}.cloudapp.azure.com/${environment}/sensor/health/`
  }

  private static async websocketURL(resourceGroup: ResourceGroup, hubName: string): Promise<string> {
    return `wss://${resourceGroup.name}wps.webpubsub.azure.com:443/client/hubs/${hubName}`
  }

  private static getRegion() {
    return (process.env['REGION'] ?? '').toLowerCase().replace(/ /g, '')
  }
}
