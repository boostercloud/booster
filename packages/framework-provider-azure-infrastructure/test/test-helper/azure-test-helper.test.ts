import { expect } from '../expect'
import * as sinon from 'sinon'
import * as identity from '@azure/identity'
import { CosmosClient } from '@azure/cosmos'
import * as cli from '../../src/infrastructure/helper/az-cli-helper'
import * as endpoints from '../../src/test-helper/cosmos-endpoint'
import { configuration } from '../../src/infrastructure/helper/params'
import { AzureTestHelper } from '../../src/test-helper/azure-test-helper'

describe('AzureTestHelper Cosmos authentication', () => {
  const sandbox = sinon.createSandbox()
  const endpoint = 'https://test.documents.azure.com/'
  let clients: CosmosClient[]
  let keys: sinon.SinonStub
  let metadata: sinon.SinonStub
  let credential: sinon.SinonStub

  beforeEach(() => {
    clients = []
    sandbox.stub(console, 'log')
    sandbox.stub(AzureTestHelper, 'checkResourceGroup').resolves({ name: 'testazure' } as never)
    for (const field of ['appId', 'tenantId', 'secret', 'subscriptionId'] as const) {
      sandbox.stub(configuration, field).value(`test-${field}`)
    }
    sandbox.stub(configuration, 'region').value('westeurope')
    keys = sandbox.stub(cli, 'getCosmosConnectionStrings').resolves({
      connectionStrings: [{ connectionString: `AccountEndpoint=${endpoint};AccountKey=dGVzdA==;` }],
    })
    metadata = sandbox.stub(endpoints, 'getCosmosEndpoint').resolves(endpoint)
    credential = sandbox.stub().returns({
      getToken: sandbox.stub().rejects(new Error('Unexpected token request')),
    })
    sandbox.stub(identity, 'DefaultAzureCredential').get(() => credential)
  })

  afterEach(() => {
    clients.forEach((client) => client.dispose())
    sandbox.restore()
  })

  async function build(options?: Parameters<typeof AzureTestHelper.build>[2]): Promise<AzureTestHelper> {
    const helper = await AzureTestHelper.build('test', 'azure', options)
    clients.push(helper.counters.db)
    return helper
  }

  it('preserves the two-argument key default and shares the client with counters and queries', async () => {
    const helper = await build()
    expect(keys).to.have.been.calledOnceWithExactly('test', 'azure')
    expect(metadata).not.to.have.been.called
    expect(credential).not.to.have.been.called
    expect(helper.counters.db).to.equal(helper.queries.db)
    expect(helper.counters.db).to.be.instanceOf(CosmosClient)
  })

  it('also accepts explicit connectionString mode', async () => {
    await build({ cosmosAuth: 'connectionString' })
    expect(keys).to.have.been.calledOnce
  })

  it('uses the runner default credential without deployment secrets or key lookup', async () => {
    for (const field of ['appId', 'tenantId', 'secret', 'subscriptionId'] as const) {
      sandbox.stub(configuration, field).value('')
    }
    const helper = await build({ cosmosAuth: 'managedIdentity' })
    expect(keys).not.to.have.been.called
    expect(metadata).to.have.been.calledOnceWithExactly('testazure', undefined)
    expect(credential.callCount).to.equal(1)
    expect(credential.firstCall.args).to.deep.equal([{}])
    expect(helper.counters.db).to.equal(helper.queries.db)
  })

  it('accepts a separate observer client ID and an explicit endpoint', async () => {
    await build({ cosmosAuth: 'managedIdentity', cosmosEndpoint: endpoint, observerClientId: 'observer-id' })
    expect(credential).to.have.been.calledOnceWithExactly({ managedIdentityClientId: 'observer-id' })
    expect(metadata).to.have.been.calledOnceWithExactly('testazure', endpoint)
    expect(keys).not.to.have.been.called
  })

  for (const cosmosAuth of ['', 'key', 'ManagedIdentity', 'unknown']) {
    it(`rejects invalid authentication mode ${JSON.stringify(cosmosAuth)} before any Azure lookup`, async () => {
      await expect(build({ cosmosAuth })).to.be.rejectedWith('Invalid Cosmos authentication mode')
      expect(AzureTestHelper.checkResourceGroup).not.to.have.been.called
      expect(keys).not.to.have.been.called
      expect(metadata).not.to.have.been.called
    })
  }

  it('rejects identity options in key mode', async () => {
    await expect(build({ cosmosEndpoint: endpoint })).to.be.rejectedWith('require managedIdentity')
    await expect(build({ observerClientId: 'observer-id' })).to.be.rejectedWith('require managedIdentity')
    expect(keys).not.to.have.been.called
  })

  it('rejects a blank explicit observer ID', async () => {
    await expect(build({ cosmosAuth: 'managedIdentity', observerClientId: ' ' })).to.be.rejectedWith(
      'must not be empty'
    )
    expect(keys).not.to.have.been.called
  })

  it('does not fall back to keys on endpoint discovery failure', async () => {
    metadata.rejects(new Error('Endpoint discovery failed'))
    await expect(build({ cosmosAuth: 'managedIdentity' })).to.be.rejectedWith('Endpoint discovery failed')
    expect(keys).not.to.have.been.called
    expect(credential).not.to.have.been.called
  })

  it('reports absent connection details in key mode', async () => {
    keys.resolves({ connectionStrings: [] })
    await expect(build()).to.be.rejectedWith('Unable to get cosmos connection details')
  })

  it('does not print configured credential values in missing-configuration errors', () => {
    sandbox.stub(configuration, 'appId').value('')
    expect(() => AzureTestHelper.ensureAzureConfiguration()).to.throw('AZURE_SECRET')
    try {
      AzureTestHelper.ensureAzureConfiguration()
    } catch (error) {
      for (const field of ['tenantId', 'secret', 'subscriptionId'] as const) {
        expect((error as Error).message).not.to.include(configuration[field])
      }
    }
  })

  it('still requires region in identity mode', async () => {
    sandbox.stub(configuration, 'region').value('')
    await expect(build({ cosmosAuth: 'managedIdentity' })).to.be.rejectedWith('Azure region')
    expect(keys).not.to.have.been.called
  })
})
