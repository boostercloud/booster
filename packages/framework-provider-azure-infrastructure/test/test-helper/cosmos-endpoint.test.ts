import { expect } from '../expect'
import * as sinon from 'sinon'
import * as childProcess from 'child_process'
import { EventEmitter } from 'events'
import { getCosmosEndpoint, validateCosmosEndpoint } from '../../src/test-helper/cosmos-endpoint'

describe('Cosmos test-helper endpoint metadata', () => {
  const sandbox = sinon.createSandbox()
  const endpoint = 'https://test.documents.azure.com/'
  let spawn: sinon.SinonStub
  let output: string
  let exitCode: number

  beforeEach(() => {
    output = JSON.stringify(endpoint)
    exitCode = 0
    spawn = sandbox.stub(childProcess, 'spawn').callsFake(() => {
      const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter() })
      process.nextTick(() => {
        child.stdout.emit('data', Buffer.from(output))
        child.stderr.emit('data', Buffer.from('private CLI diagnostics'))
        child.emit('close', exitCode)
      })
      return child as childProcess.ChildProcessWithoutNullStreams
    })
  })

  afterEach(() => sandbox.restore())

  it('uses only nonsecret account metadata, never keys or connection strings', async () => {
    expect(await getCosmosEndpoint('testazure')).to.equal(endpoint)
    expect(spawn).to.have.been.calledOnceWithExactly(
      'az',
      [
        'cosmosdb',
        'show',
        '--resource-group',
        'testazure',
        '--name',
        'testazurecdba',
        '--query',
        'documentEndpoint',
        '--output',
        'json',
      ],
      { cwd: '.', stdio: 'pipe' }
    )
  })

  it('uses a validated explicit endpoint without invoking Azure CLI', async () => {
    expect(await getCosmosEndpoint('testazure', 'https://test.documents.azure.com:443')).to.equal(endpoint)
    expect(spawn).not.to.have.been.called
  })

  for (const invalid of [
    '',
    'http://test.documents.azure.com',
    'not-an-endpoint',
    ' https://test.documents.azure.com',
    'https://user:password@test.documents.azure.com/',
    'https://test.documents.azure.com/path',
    'https://test.documents.azure.com/?key=private',
    'https://test.documents.azure.com/#private',
    'https://test.documents.azure.com:123/',
    undefined,
    null,
    {},
    [],
  ]) {
    it(`rejects invalid endpoint shape ${JSON.stringify(invalid)}`, () => {
      expect(() => validateCosmosEndpoint(invalid)).to.throw('Invalid Cosmos endpoint')
    })
  }

  it('rejects an invalid explicit endpoint without CLI fallback or leaking its contents', async () => {
    await expect(getCosmosEndpoint('testazure', 'private-value')).to.be.rejectedWith('Invalid Cosmos endpoint')
    expect(spawn).not.to.have.been.called
  })

  it('rejects invalid account lookup names before invoking the CLI', async () => {
    await expect(getCosmosEndpoint('test;command')).to.be.rejectedWith('Invalid resource group name')
    expect(spawn).not.to.have.been.called
  })

  it('redacts Azure CLI errors', async () => {
    exitCode = 1
    await expect(getCosmosEndpoint('testazure')).to.be.rejectedWith(
      'Unable to discover Cosmos endpoint. Set an explicit Cosmos endpoint or check Azure CLI access.'
    )
  })

  it('reports malformed CLI output without echoing it', async () => {
    output = 'private malformed output'
    await expect(getCosmosEndpoint('testazure')).to.be.rejectedWith('Unable to discover Cosmos endpoint')
  })

  it('rejects missing endpoint metadata', async () => {
    output = 'null'
    await expect(getCosmosEndpoint('testazure')).to.be.rejectedWith('Invalid Cosmos endpoint')
  })
})
