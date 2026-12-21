/* eslint-disable @typescript-eslint/no-explicit-any */
import { HasInfrastructure, ProviderLibrary, RocketDescriptor } from '@boostercloud/framework-types'
import { healthRequestResult, requestFailed, requestSucceeded } from './library/api-adapter'
import { rawGraphQLRequestToEnvelope } from './library/graphql-adapter'
import {
  rawEventsToEnvelopes,
  readEntityEventsSince,
  readEntityLatestSnapshot,
  storeDispatchedEvent,
  storeSnapshot,
} from './library/events-adapter'
import { environmentVarNames } from './constants'
import { createCosmosClient } from './helpers/cosmos-client'
import { bindCosmos } from './helpers/cosmos-auth-diagnostics'
import {
  deleteReadModel,
  fetchReadModel,
  rawReadModelEventsToEnvelopes,
  storeReadModel,
} from './library/read-model-adapter'
import { searchReadModel } from './library/searcher-adapter'
import { rawScheduledInputToEnvelope } from './library/scheduled-adapter'
import { searchEntitiesIds, searchEvents } from './library/events-searcher-adapter'
import {
  deleteAllSubscriptions,
  deleteSubscription,
  fetchSubscriptions,
  subscribeToReadModel,
} from './library/subscription-adapter'
import {
  deleteConnectionData,
  fetchConnectionData,
  sendMessageToConnection,
  storeConnectionData,
} from './library/connections-adapter'
import { rawRocketInputToEnvelope } from './library/rocket-adapter'
import { produceEventsStream } from './library/events-stream-producer-adapter'
import { EventHubProducerClient, RetryMode } from '@azure/event-hubs'
import { CosmosClient } from '@azure/cosmos'
import { dedupEventStream, rawEventsStreamToEnvelopes } from './library/events-stream-consumer-adapter'
import {
  areDatabaseReadModelsUp,
  areRocketFunctionsUp,
  databaseEventsHealthDetails,
  databaseReadModelsHealthDetails,
  databaseUrl,
  graphqlFunctionUrl,
  isDatabaseEventUp,
  isGraphQLFunctionUp,
  rawRequestToSensorHealth,
} from './library/health-adapter'
import { deleteEvent, deleteSnapshot, findDeletableEvent, findDeletableSnapshot } from './library/event-delete-adapter'
import { storeEvents } from './library/events-store-adapter'

let cosmosClient: CosmosClient
const initializedCosmosClient = createCosmosClient()
if (!initializedCosmosClient) {
  cosmosClient = {} as any
} else {
  cosmosClient = initializedCosmosClient
}

let producer: EventHubProducerClient
const eventHubConnectionString = process.env[environmentVarNames.eventHubConnectionString]
const eventHubName = process.env[environmentVarNames.eventHubName]
const DEFAULT_MAX_RETRY = 5
const DEFAULT_EVENT_HUB_MODE = RetryMode.Exponential
if (
  typeof eventHubConnectionString === 'undefined' ||
  typeof eventHubName === 'undefined' ||
  eventHubConnectionString === '' ||
  eventHubName === ''
) {
  producer = {} as any
} else {
  const maxRetries = process.env[environmentVarNames.eventHubMaxRetries]
    ? Number(process.env[environmentVarNames.eventHubMaxRetries])
    : DEFAULT_MAX_RETRY
  const mode =
    process.env[environmentVarNames.eventHubMaxRetries] &&
    process.env[environmentVarNames.eventHubMode]?.toUpperCase() === 'FIXED'
      ? RetryMode.Fixed
      : DEFAULT_EVENT_HUB_MODE
  producer = new EventHubProducerClient(eventHubConnectionString, eventHubName, {
    retryOptions: {
      maxRetries: maxRetries,
      mode: mode,
    },
  })
}

/* We load the infrastructure package dynamically here to avoid including it in the
 * dependencies that are deployed in the lambda functions. The infrastructure
 * package is only used during the deploy.
 */
export function loadInfrastructurePackage(packageName: string): HasInfrastructure {
  return require(packageName)
}

export const Provider = (rockets?: RocketDescriptor[]): ProviderLibrary => ({
  // ProviderEventsLibrary
  events: {
    rawToEnvelopes: rawEventsToEnvelopes,
    rawStreamToEnvelopes: rawEventsStreamToEnvelopes,
    dedupEventStream: bindCosmos(dedupEventStream, cosmosClient),
    produce: produceEventsStream.bind(null, producer),
    store: bindCosmos(storeEvents, cosmosClient),
    storeSnapshot: bindCosmos(storeSnapshot, cosmosClient),
    forEntitySince: bindCosmos(readEntityEventsSince, cosmosClient),
    latestEntitySnapshot: bindCosmos(readEntityLatestSnapshot, cosmosClient),
    search: bindCosmos(searchEvents, cosmosClient),
    searchEntitiesIDs: bindCosmos(searchEntitiesIds, cosmosClient),
    storeDispatched: bindCosmos(storeDispatchedEvent, cosmosClient),
    findDeletableEvent: bindCosmos(findDeletableEvent, cosmosClient),
    findDeletableSnapshot: bindCosmos(findDeletableSnapshot, cosmosClient),
    deleteEvent: bindCosmos(deleteEvent, cosmosClient),
    deleteSnapshot: bindCosmos(deleteSnapshot, cosmosClient),
  },
  // ProviderReadModelsLibrary
  readModels: {
    fetch: bindCosmos(fetchReadModel, cosmosClient),
    search: bindCosmos(searchReadModel, cosmosClient),
    rawToEnvelopes: rawReadModelEventsToEnvelopes,
    store: bindCosmos(storeReadModel, cosmosClient),
    delete: bindCosmos(deleteReadModel, cosmosClient),
    subscribe: bindCosmos(subscribeToReadModel, cosmosClient),
    fetchSubscriptions: bindCosmos(fetchSubscriptions, cosmosClient),
    deleteSubscription: bindCosmos(deleteSubscription, cosmosClient),
    deleteAllSubscriptions: bindCosmos(deleteAllSubscriptions, cosmosClient),
  },
  // ProviderGraphQLLibrary
  graphQL: {
    rawToEnvelope: rawGraphQLRequestToEnvelope,
    handleResult: requestSucceeded,
  },
  // ProviderAPIHandling
  api: {
    requestSucceeded,
    requestFailed,
    healthRequestResult,
  },
  connections: {
    storeData: bindCosmos(storeConnectionData, cosmosClient),
    fetchData: bindCosmos(fetchConnectionData, cosmosClient),
    deleteData: bindCosmos(deleteConnectionData, cosmosClient),
    sendMessage: sendMessageToConnection,
  },
  // ScheduledCommandsLibrary
  scheduled: {
    rawToEnvelope: rawScheduledInputToEnvelope,
  },
  rockets: {
    rawToEnvelopes: rawRocketInputToEnvelope,
  },
  sensor: {
    databaseEventsHealthDetails: bindCosmos(databaseEventsHealthDetails, cosmosClient),
    databaseReadModelsHealthDetails: bindCosmos(databaseReadModelsHealthDetails, cosmosClient),
    isDatabaseEventUp: bindCosmos(isDatabaseEventUp, cosmosClient),
    areDatabaseReadModelsUp: bindCosmos(areDatabaseReadModelsUp, cosmosClient),
    databaseUrls: bindCosmos(databaseUrl, cosmosClient),
    graphQLFunctionUrl: graphqlFunctionUrl,
    isGraphQLFunctionUp: isGraphQLFunctionUp,
    rawRequestToHealthEnvelope: rawRequestToSensorHealth,
    areRocketFunctionsUp: areRocketFunctionsUp,
  },
  // ProviderInfrastructureGetter
  infrastructure: () => {
    const infrastructurePackageName = require('../package.json').name + '-infrastructure'
    let infrastructure: HasInfrastructure | undefined

    try {
      infrastructure = loadInfrastructurePackage(infrastructurePackageName)
    } catch (e) {
      throw new Error(
        `The Azure infrastructure package could not be loaded. The following error was thrown: ${e.message}. Please ensure that one of the following actions has been done:\n` +
          `  - It has been specified in your "devDependencies" section of your "package.json" file. You can do so by running 'npm install --save-dev ${infrastructurePackageName}'\n` +
          `  - Or it has been installed globally. You can do so by running 'npm install -g ${infrastructurePackageName}'`
      )
    }

    return infrastructure.Infrastructure(rockets)
  },
})

export * from './constants'
export { createCosmosClient, CosmosEnvironment } from './helpers/cosmos-client'
export * from './types/azure-func-types'
