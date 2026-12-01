import { enableAutoUnmount, flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { message } from 'ant-design-vue'
import WebMap from '@supermapgis/mapboxgl/components/web-map/webmap.vue'

type FailureEvent = {
  error?: unknown
  layer?: { name?: string }
  map?: unknown
  error_code?: string
  sourceId?: string
}
const observed = vi.hoisted(() => ({
  handlers: [] as Record<string, (event: FailureEvent) => void>[]
}))
// 保留父组件真实的控件选择与渲染，仅隔离地图引擎和子控件内部实现，避免依赖 GPU 和网络。
vi.mock('@supermapgis/iclient-components-core/mapboxgl/src/WebMapViewModel', () => ({
  default: class {
    options = {}
    on = vi.fn((handlers: Record<string, (event: FailureEvent) => void>) =>
      observed.handlers.push(handlers)
    )
    un = vi.fn()
    cleanWebMap = vi.fn()
  }
}))
vi.mock('@supermapgis/iclient-components-core/core/types/map-event', () => ({
  default: { deleteMap: vi.fn(), setMap: vi.fn() }
}))
vi.mock('@supermapgis/common/hooks/index.common', () => ({
  useVmProps: () => ({ setViewModel: vi.fn() }),
  useLocale: () => ({ t: (key: string) => key }),
  useEventListeners: () => ({ eventListenerNames: [] })
}))
vi.mock('@supermapgis/common/components/spin/Spin', () => ({ default: {} }))
vi.mock('@supermapgis/mapboxgl/components/zoom/zoom.vue', () => ({ default: {} }))
vi.mock('@supermapgis/mapboxgl/components/reset-view/reset-view.vue', () => ({ default: {} }))
vi.mock('@supermapgis/mapboxgl/components/compass/compass.vue', () => ({ default: {} }))
vi.mock('@supermapgis/mapboxgl/components/draw/draw.vue', () => ({ default: {} }))
vi.mock('@supermapgis/mapboxgl/components/identify/identify.vue', () => ({ default: {} }))
vi.mock('@supermapgis/mapboxgl/components/pan/pan.vue', () => ({ default: {} }))
vi.mock('@supermapgis/mapboxgl/components/layer-list/layer-list.vue', () => ({ default: {} }))
vi.mock('@supermapgis/mapboxgl/components/measure/measure.vue', () => ({ default: {} }))
vi.mock('@supermapgis/mapboxgl/components/query/query.vue', () => ({ default: {} }))
vi.mock('@supermapgis/mapboxgl/components/search/search.vue', () => ({ default: {} }))
vi.mock('@supermapgis/mapboxgl/components/scale/scale.vue', () => ({ default: {} }))
vi.mock('@supermapgis/mapboxgl/components/mini-map/mini-map.vue', () => ({ default: {} }))
vi.mock('@supermapgis/mapboxgl/components/attribute-popup/attribute-popup.vue', () => ({
  default: {}
}))
vi.mock('@supermapgis/mapboxgl/components/legend/legend.vue', () => ({ default: {} }))
vi.mock('@supermapgis/mapboxgl/components/base-layer-switcher/base-layer-switcher.vue', () => ({
  default: {}
}))
vi.mock('@supermapgis/mapboxgl/components/data-editor/data-editor.vue', () => ({ default: {} }))
vi.mock('@supermapgis/mapboxgl/components/coordinate-conversion/coordinate-conversion.vue', () => ({
  default: {
    name: 'SmCoordinateConversion',
    props: [
      'show',
      'showLocation',
      'position',
      'collapsed',
      'headerName',
      'background',
      'textColor'
    ],
    template: '<div />'
  }
}))

enableAutoUnmount(afterEach)
let errorTip: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  observed.handlers.length = 0
  errorTip = vi.spyOn(message, 'error')
})
afterEach(() => {
  message.destroy()
  errorTip.mockRestore()
})
const mountMap = () => {
  const wrapper = mount(WebMap, { props: { autoresize: false, defaultLoading: false } })
  return { wrapper, handlers: observed.handlers.at(-1)! }
}
const tips = () =>
  [...document.querySelectorAll('.ant-message-notice-content')].map(node => node.textContent)

const createMap = () => {
  const listeners = new Map<string, Set<(event: FailureEvent) => void>>()
  const map = {
    listeners,
    resize: vi.fn(),
    on: vi.fn((name: string, listener: (event: FailureEvent) => void) => {
      if (!listeners.has(name)) listeners.set(name, new Set())
      listeners.get(name)!.add(listener)
      return map
    }),
    off: vi.fn((name: string, listener: (event: FailureEvent) => void) => {
      listeners.get(name)?.delete(listener)
      return map
    }),
    fire(name: string, event: FailureEvent) {
      listeners.get(name)?.forEach(listener => listener(event))
    }
  }
  return map
}

describe('SmWebMap error notifications', () => {
  it('merges repeated legacy SDK messages and preserves every original layer failure', async () => {
    const { wrapper, handlers } = mountMap()
    // 旧版 iClient 会把服务失败对象转成 Error；组件按实际收到的文案判重，不推测已丢失的原因。
    const events = Array.from({ length: 21 }, (_, index) => ({
      error: new Error(
        String({ error: { code: 401, errorMsg: 'Access denied' }, options: { requestId: index } })
      ),
      layer: { name: 'Layer ' + index },
      map: { id: 'map' }
    }))
    events.forEach(event => handlers.layercreatefailed(event))
    await flushPromises()
    expect(tips()).toEqual(['webmap.getLayerInfoFailed[object Object]'])
    const emitted = wrapper.emitted('getLayerDatasourceFailed')!
    expect(emitted).toHaveLength(21)
    events.forEach((event, index) => {
      const actual = emitted[index][0] as FailureEvent
      expect(actual.error).toBe(event.error)
      expect(actual.layer).toBe(event.layer)
      expect(actual.map).toBe(event.map)
    })
  })

  it('keeps different visible error messages separate', async () => {
    const { handlers } = mountMap()
    handlers.layercreatefailed({ error: new Error('Query failed') })
    handlers.layercreatefailed({ error: new Error('Connection refused') })
    await flushPromises()
    expect(tips()).toHaveLength(2)
    expect(tips().join(' ')).toContain('Query failed')
    expect(tips().join(' ')).toContain('Connection refused')
  })

  it('keeps the existing display of string and SDK-wrapped native errors', async () => {
    const { handlers } = mountMap()
    handlers.layercreatefailed({ error: 'Request failed' })
    handlers.layercreatefailed({ error: new Error(String(new TypeError('Failed to fetch'))) })
    await flushPromises()
    expect(tips()).toContain('webmap.getLayerInfoFailedRequest failed')
    expect(tips()).toContain('webmap.getLayerInfoFailedTypeError: Failed to fetch')
  })

  it('does not alter errors or serialize their cyclic metadata', async () => {
    const { wrapper, handlers } = mountMap()
    const error = Object.assign(new TypeError('Query failed'), { code: 500, cause: {} as unknown })
    error.cause = error
    const properties = Object.getOwnPropertyDescriptors(error)
    expect(() => handlers.layercreatefailed({ error })).not.toThrow()
    await flushPromises()
    expect(tips()).toEqual(['webmap.getLayerInfoFailedQuery failed'])
    expect((wrapper.emitted('getLayerDatasourceFailed')![0][0] as FailureEvent).error).toBe(error)
    expect(Object.getOwnPropertyDescriptors(error)).toEqual(properties)
  })

  it('isolates the same message between map instances', async () => {
    const first = mountMap()
    const second = mountMap()
    first.handlers.layercreatefailed({ error: 'Request failed' })
    second.handlers.layercreatefailed({ error: 'Request failed' })
    await flushPromises()
    expect(tips()).toHaveLength(2)
  })

  it('keeps unsupported-data tips and ignores callbacks after unmount', async () => {
    const { wrapper, handlers } = mountMap()
    handlers.layercreatefailed({ error: 'SAMPLE DATA is not supported' })
    handlers.layercreatefailed({ error: 'SAMPLE DATA is not supported' })
    handlers.layercreatefailed({
      error: 'drill unsupported',
      error_code: 'DRILL_LAYERS_NOT_SUPPORTED'
    })
    await flushPromises()
    expect(tips()).toHaveLength(2)
    expect(tips()).toContain('webmap.sampleDataNotSupport')
    expect(tips()).toContain('webmap.drillLayersNotSupport')
    const before = errorTip.mock.calls.length
    wrapper.unmount()
    handlers.layercreatefailed({ error: 'Late failure' })
    expect(errorTip).toHaveBeenCalledTimes(before)
  })

  it('keeps map and layer messages separate and preserves the map failure event', async () => {
    const { wrapper, handlers } = mountMap()
    const error = new Error('Request failed')
    handlers.mapcreatefailed({ error })
    handlers.layercreatefailed({ error })
    await flushPromises()
    expect(tips()).toHaveLength(2)
    expect((wrapper.emitted('getMapFailed')![0][0] as FailureEvent).error).toBe(error)
  })

  it('shows the same failure again after the previous notification was dismissed', async () => {
    const { wrapper, handlers } = mountMap()
    handlers.layercreatefailed({ error: 'Request failed' })
    await flushPromises()
    expect(tips()).toHaveLength(1)
    message.destroy()
    await flushPromises()
    expect(tips()).toHaveLength(0)
    handlers.layercreatefailed({ error: 'Request failed' })
    await flushPromises()
    expect(tips()).toHaveLength(1)
    expect(wrapper.emitted('getLayerDatasourceFailed')).toHaveLength(2)
  })

  it('shows and merges native tile failures before layer loading completes', async () => {
    const { wrapper, handlers } = mountMap()
    const map = createMap()
    handlers.mapinitialized({ map })
    for (let index = 0; index < 21; index++) {
      map.fire('error', { error: new TypeError('Failed to fetch'), sourceId: 'tiles' })
    }
    await flushPromises()
    expect(tips()).toEqual(['webmap.getLayerInfoFailedFailed to fetch'])
    expect(wrapper.emitted('getLayerDatasourceFailed')).toBeUndefined()
    expect(wrapper.emitted('load')).toBeUndefined()
  })

  it('binds one runtime error listener when initialization and load refer to the same map', async () => {
    const { wrapper, handlers } = mountMap()
    const map = createMap()
    handlers.mapinitialized({ map })
    handlers.addlayerssucceeded({ map })
    expect(map.on.mock.calls.filter(([name]) => name === 'error')).toHaveLength(1)
    expect(map.listeners.get('error')?.size).toBe(1)
    expect(wrapper.emitted('load')).toEqual([[{ map }]])
    map.fire('error', { error: new Error('Tile request failed') })
    await flushPromises()
    expect(tips()).toEqual(['webmap.getLayerInfoFailedTile request failed'])
  })

  it('also binds runtime errors when the map is first supplied by the loaded event', async () => {
    const { handlers } = mountMap()
    const map = createMap()
    handlers.addlayerssucceeded({ map })
    map.fire('error', { error: new TypeError('Failed to fetch') })
    await flushPromises()
    expect(tips()).toEqual(['webmap.getLayerInfoFailedFailed to fetch'])
  })

  it('detaches runtime listeners when maps are replaced, removed or the component unmounts', async () => {
    const { wrapper, handlers } = mountMap()
    const first = createMap()
    const second = createMap()
    handlers.mapinitialized({ map: first })
    handlers.mapinitialized({ map: second })
    expect(first.listeners.get('error')?.size).toBe(0)
    first.fire('error', { error: new Error('Replaced map failure') })
    await flushPromises()
    expect(tips()).toHaveLength(0)
    second.fire('error', { error: new Error('Active map failure') })
    await flushPromises()
    expect(tips()).toEqual(['webmap.getLayerInfoFailedActive map failure'])
    handlers.mapbeforeremove({ map: second })
    expect(second.listeners.get('error')?.size).toBe(0)
    const before = errorTip.mock.calls.length
    second.fire('error', { error: new Error('Removed map failure') })
    handlers.mapinitialized({ map: first })
    wrapper.unmount()
    expect(first.listeners.get('error')?.size).toBe(0)
    first.fire('error', { error: new Error('Unmounted map failure') })
    handlers.mapinitialized({ map: second })
    expect(second.listeners.get('error')?.size).toBe(0)
    expect(errorTip).toHaveBeenCalledTimes(before)
  })

  it('shows a recurring tile failure after the previous notice expires naturally', async () => {
    const { handlers } = mountMap()
    const map = createMap()
    handlers.mapinitialized({ map })
    map.fire('error', { error: new TypeError('Failed to fetch') })
    await flushPromises()
    expect(tips()).toHaveLength(1)
    await vi.waitFor(() => expect(tips()).toHaveLength(0), { timeout: 4500 })
    map.fire('error', { error: new TypeError('Failed to fetch') })
    await flushPromises()
    expect(tips()).toEqual(['webmap.getLayerInfoFailedFailed to fetch'])
  })
})
