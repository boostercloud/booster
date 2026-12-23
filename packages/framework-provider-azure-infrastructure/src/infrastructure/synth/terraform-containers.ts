import { TerraformStack } from 'cdktn'
import { cosmosdbAccount, cosmosdbSqlContainer, cosmosdbSqlDatabase } from '@cdktn/provider-azurerm'
import { toTerraformName } from '../helper/utils'
import { BoosterConfig } from '@boostercloud/framework-types'
import {
  connectionsStoreAttributes,
  dedupAttributes,
  eventsStoreAttributes,
  subscriptionsStoreAttributes,
} from '@boostercloud/framework-provider-azure'
import { AzurermProvider } from '@cdktn/provider-azurerm/lib/provider'

import { MAX_CONTAINER_THROUGHPUT } from '../constants'
import { ApplicationSynthStack } from '../types/application-synth-stack'
import {
  COSMOS_LEASE_CONTAINER_NAMES,
  cosmosLeaseContainerNames,
  resolveCosmosAuth,
} from '../helper/cosmos-auth-config'

export class TerraformContainers {
  static build(
    { terraformStack, azureProvider, appPrefix, cosmosdbDatabase, cosmosdbSqlDatabase }: ApplicationSynthStack,
    config: BoosterConfig
  ): Array<cosmosdbSqlContainer.CosmosdbSqlContainer> {
    if (!cosmosdbDatabase) {
      throw new Error('Undefined cosmosdbDatabase resource')
    }
    if (!cosmosdbSqlDatabase) {
      throw new Error('Undefined cosmosdbSqlDatabase resource')
    }
    const cosmosdbSqlEventContainer = this.createEventContainer(
      azureProvider,
      appPrefix,
      terraformStack,
      config,
      cosmosdbDatabase,
      cosmosdbSqlDatabase
    )
    const dispatchedEventsContainer = this.createDispatchedEventsContainer(
      azureProvider,
      appPrefix,
      terraformStack,
      config,
      cosmosdbDatabase,
      cosmosdbSqlDatabase
    )
    const readModels = Object.keys(config.readModels).map((readModel) =>
      this.createReadModel(azureProvider, terraformStack, config, readModel, cosmosdbDatabase, cosmosdbSqlDatabase)
    )
    if (config.enableSubscriptions) {
      const subscriptionsContainer = this.createSubscriptionsContainer(
        azureProvider,
        appPrefix,
        terraformStack,
        config,
        cosmosdbDatabase,
        cosmosdbSqlDatabase
      )

      const connectionsContainer = this.createConnectionsContainer(
        azureProvider,
        appPrefix,
        terraformStack,
        config,
        cosmosdbDatabase,
        cosmosdbSqlDatabase
      )
      return [
        cosmosdbSqlEventContainer,
        dispatchedEventsContainer,
        subscriptionsContainer,
        connectionsContainer,
      ].concat(
        readModels,
        this.createLeaseContainers(
          azureProvider,
          terraformStack,
          appPrefix,
          config,
          cosmosdbDatabase,
          cosmosdbSqlDatabase
        )
      )
    }
    return [cosmosdbSqlEventContainer].concat(
      readModels,
      this.createLeaseContainers(
        azureProvider,
        terraformStack,
        appPrefix,
        config,
        cosmosdbDatabase,
        cosmosdbSqlDatabase
      )
    )
  }

  private static createLeaseContainers(
    providerResource: AzurermProvider,
    terraformStackResource: TerraformStack,
    appPrefix: string,
    config: BoosterConfig,
    account: cosmosdbAccount.CosmosdbAccount,
    database: cosmosdbSqlDatabase.CosmosdbSqlDatabase
  ): Array<cosmosdbSqlContainer.CosmosdbSqlContainer> {
    if (resolveCosmosAuth(config).mode !== 'managedIdentity') {
      this.releaseLeaseContainers(terraformStackResource, appPrefix)
      return []
    }
    return cosmosLeaseContainerNames(config).map(
      (name) =>
        new cosmosdbSqlContainer.CosmosdbSqlContainer(
          terraformStackResource,
          this.leaseContainerId(appPrefix, name),
          {
            name,
            resourceGroupName: account.resourceGroupName,
            accountName: account.name,
            databaseName: database.name,
            partitionKeyPaths: ['/id'],
            partitionKeyVersion: 2,
            // No throughput of its own: it shares the database's, like the leases container the triggers create,
            // so an existing one can be imported (Azure can't switch a container from shared to dedicated).
            provider: providerResource,
          }
        )
    )
  }

  private static leaseContainerId(appPrefix: string, name: string): string {
    return toTerraformName(appPrefix, `lease-${name}`)
  }

  /**
   * In key mode the triggers manage the lease containers themselves. If an earlier identity-mode deploy put them in
   * the Terraform state, stop managing them without destroying them, so the change feed checkpoints survive a
   * switch back to connection strings. Terraform ignores this for addresses that are not in the state.
   */
  private static releaseLeaseContainers(terraformStackResource: TerraformStack, appPrefix: string): void {
    terraformStackResource.addOverride(
      'removed',
      COSMOS_LEASE_CONTAINER_NAMES.map((name) => ({
        from: `${cosmosdbSqlContainer.CosmosdbSqlContainer.tfResourceType}.${this.leaseContainerId(appPrefix, name)}`,
        lifecycle: { destroy: false },
      }))
    )
  }

  private static createEventContainer(
    providerResource: AzurermProvider,
    appPrefix: string,
    terraformStackResource: TerraformStack,
    config: BoosterConfig,
    cosmosdbDatabaseResource: cosmosdbAccount.CosmosdbAccount,
    cosmosdbSqlDatabaseResource: cosmosdbSqlDatabase.CosmosdbSqlDatabase
  ): cosmosdbSqlContainer.CosmosdbSqlContainer {
    const idEvent = toTerraformName(appPrefix, 'events')
    return new cosmosdbSqlContainer.CosmosdbSqlContainer(terraformStackResource, idEvent, {
      name: config.resourceNames.eventsStore,
      resourceGroupName: cosmosdbDatabaseResource.resourceGroupName,
      accountName: cosmosdbDatabaseResource.name,
      databaseName: cosmosdbSqlDatabaseResource.name,
      partitionKeyPaths: [`/${eventsStoreAttributes.partitionKey}`],
      partitionKeyVersion: 2,
      autoscaleSettings: {
        maxThroughput: MAX_CONTAINER_THROUGHPUT,
      },
      provider: providerResource,
    })
  }

  private static createDispatchedEventsContainer(
    providerResource: AzurermProvider,
    appPrefix: string,
    terraformStackResource: TerraformStack,
    config: BoosterConfig,
    cosmosdbDatabaseResource: cosmosdbAccount.CosmosdbAccount,
    cosmosdbSqlDatabaseResource: cosmosdbSqlDatabase.CosmosdbSqlDatabase
  ): cosmosdbSqlContainer.CosmosdbSqlContainer {
    const idEvent = toTerraformName(appPrefix, 'dispatched-events')
    return new cosmosdbSqlContainer.CosmosdbSqlContainer(terraformStackResource, idEvent, {
      name: config.resourceNames.dispatchedEventsStore,
      resourceGroupName: cosmosdbDatabaseResource.resourceGroupName,
      accountName: cosmosdbDatabaseResource.name,
      databaseName: cosmosdbSqlDatabaseResource.name,
      partitionKeyPaths: ['/eventId'],
      partitionKeyVersion: 2,
      uniqueKey: [{ paths: ['/eventId'] }],
      autoscaleSettings: {
        maxThroughput: MAX_CONTAINER_THROUGHPUT,
      },
      defaultTtl: config.dispatchedEventsTtl,
      provider: providerResource,
    })
  }

  private static createReadModel(
    providerResource: AzurermProvider,
    terraformStackResource: TerraformStack,
    config: BoosterConfig,
    readModel: string,
    cosmosdbDatabaseResource: cosmosdbAccount.CosmosdbAccount,
    cosmosdbSqlDatabaseResource: cosmosdbSqlDatabase.CosmosdbSqlDatabase
  ): cosmosdbSqlContainer.CosmosdbSqlContainer {
    const readModelName = config.resourceNames.forReadModel(readModel)
    const idReadModel = toTerraformName(readModel)
    return new cosmosdbSqlContainer.CosmosdbSqlContainer(terraformStackResource, idReadModel, {
      name: readModelName,
      resourceGroupName: cosmosdbDatabaseResource.resourceGroupName,
      accountName: cosmosdbDatabaseResource.name,
      databaseName: cosmosdbSqlDatabaseResource.name,
      partitionKeyPaths: ['/id'],
      partitionKeyVersion: 2,
      autoscaleSettings: {
        maxThroughput: MAX_CONTAINER_THROUGHPUT,
      },
      provider: providerResource,
    })
  }

  private static createSubscriptionsContainer(
    providerResource: AzurermProvider,
    appPrefix: string,
    terraformStackResource: TerraformStack,
    config: BoosterConfig,
    cosmosdbDatabaseResource: cosmosdbAccount.CosmosdbAccount,
    cosmosdbSqlDatabaseResource: cosmosdbSqlDatabase.CosmosdbSqlDatabase
  ): cosmosdbSqlContainer.CosmosdbSqlContainer {
    const id = toTerraformName(appPrefix, 'subscriptions-table')
    return new cosmosdbSqlContainer.CosmosdbSqlContainer(terraformStackResource, id, {
      name: config.resourceNames.subscriptionsStore,
      resourceGroupName: cosmosdbDatabaseResource.resourceGroupName,
      accountName: cosmosdbDatabaseResource.name,
      databaseName: cosmosdbSqlDatabaseResource.name,
      partitionKeyPaths: [`/${subscriptionsStoreAttributes.partitionKey}`],
      partitionKeyVersion: 2,
      defaultTtl: -1,
      autoscaleSettings: {
        maxThroughput: MAX_CONTAINER_THROUGHPUT,
      },
      provider: providerResource,
    })
  }

  private static createConnectionsContainer(
    providerResource: AzurermProvider,
    appPrefix: string,
    terraformStackResource: TerraformStack,
    config: BoosterConfig,
    cosmosdbDatabaseResource: cosmosdbAccount.CosmosdbAccount,
    cosmosdbSqlDatabaseResource: cosmosdbSqlDatabase.CosmosdbSqlDatabase
  ): cosmosdbSqlContainer.CosmosdbSqlContainer {
    const id = toTerraformName(appPrefix, 'connections-table')
    return new cosmosdbSqlContainer.CosmosdbSqlContainer(terraformStackResource, id, {
      name: config.resourceNames.connectionsStore,
      resourceGroupName: cosmosdbDatabaseResource.resourceGroupName,
      accountName: cosmosdbDatabaseResource.name,
      databaseName: cosmosdbSqlDatabaseResource.name,
      partitionKeyPaths: [`/${connectionsStoreAttributes.partitionKey}`],
      partitionKeyVersion: 2,
      defaultTtl: -1,
      autoscaleSettings: {
        maxThroughput: MAX_CONTAINER_THROUGHPUT,
      },
      provider: providerResource,
    })
  }

  static createDedupEventsContainer(
    { terraformStack, azureProvider, appPrefix, cosmosdbDatabase, cosmosdbSqlDatabase }: ApplicationSynthStack,
    config: BoosterConfig
  ): cosmosdbSqlContainer.CosmosdbSqlContainer {
    if (!cosmosdbDatabase) {
      throw new Error('Undefined cosmosdbDatabase resource')
    }
    if (!cosmosdbSqlDatabase) {
      throw new Error('Undefined cosmosdbSqlDatabase resource')
    }
    const id = toTerraformName(appPrefix, 'dedup-table')
    return new cosmosdbSqlContainer.CosmosdbSqlContainer(terraformStack, id, {
      name: config.resourceNames.eventsDedup,
      resourceGroupName: cosmosdbDatabase.resourceGroupName,
      accountName: cosmosdbDatabase.name,
      databaseName: cosmosdbSqlDatabase.name,
      partitionKeyPaths: [`/${dedupAttributes.partitionKey}`],
      uniqueKey: [{ paths: [`/${dedupAttributes.partitionKey}`] }],
      partitionKeyVersion: 2,
      defaultTtl: -1,
      autoscaleSettings: {
        maxThroughput: MAX_CONTAINER_THROUGHPUT,
      },
      provider: azureProvider,
    })
  }
}
