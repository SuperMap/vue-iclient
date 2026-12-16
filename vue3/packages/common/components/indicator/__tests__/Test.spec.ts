import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import RestService from '@supermapgis/iclient-components-core/core/utils/RestService'
import Indicator from '../indicator.vue'

describe('Indicator animation', () => {
  it('stops the current animation and updates numbers immediately after animation is disabled', async () => {
    const wrapper = mount(Indicator, {
      props: { num: 100, animated: true, duration: 10000 }
    })

    await wrapper.setProps({ num: 1000 })
    await wrapper.setProps({ animated: false })
    await nextTick()
    expect(wrapper.find('.sm-component-indicator__num').text()).toBe('1,000')

    await wrapper.setProps({ num: 200 })
    await nextTick()
    expect(wrapper.find('.sm-component-indicator__num').text()).toBe('200')
    wrapper.unmount()
  })

  it('passes empty query options when loading the configured URL', () => {
    const getData = vi.spyOn(RestService.prototype, 'getData').mockImplementation(() => undefined)
    const wrapper = mount(Indicator, { props: { url: '/data.geojson' } })

    expect(getData).toHaveBeenCalledWith('/data.geojson', {})

    wrapper.unmount()
    getData.mockRestore()
  })
})

describe('Indicator content fit', () => {
  it('fits changing content and releases observers without changing the declared font size', async () => {
    const frames: FrameRequestCallback[] = []
    const callbacks: Array<() => void> = []
    const disconnect = vi.fn()
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { callbacks.push(callback) }
      observe() {}
      disconnect = disconnect
    })
    vi.stubGlobal('MutationObserver', class {
      constructor(callback: () => void) { callbacks.push(callback) }
      observe() {}
      disconnect = disconnect
    })
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => { frames.push(callback); return frames.length })
    vi.stubGlobal('cancelAnimationFrame', vi.fn())
    const wrapper = mount(Indicator, { props: { num: 388.31, autoFit: true, fontSize: 26 } })
    try {
      const content = wrapper.find('.sm-component-indicator__content')
      Object.defineProperties(wrapper.element, { clientWidth: { value: 100 }, clientHeight: { value: 40 } })
      Object.defineProperties(content.element, { scrollWidth: { value: 200, configurable: true }, scrollHeight: { value: 40 } })
      frames.splice(0).forEach(callback => callback(0))
      await nextTick()
      expect(content.attributes('style')).toContain('scale(0.5)')
      Object.defineProperty(content.element, 'scrollWidth', { value: 400 })
      callbacks.forEach(callback => callback())
      frames.splice(0).forEach(callback => callback(0))
      await nextTick()
      expect(content.attributes('style')).toContain('scale(0.25)')
      expect(wrapper.props('fontSize')).toBe(26)
      await wrapper.setProps({ autoFit: false })
      expect(content.attributes('style') ?? '').not.toContain('scale(')
      expect(disconnect).toHaveBeenCalledTimes(2)
    } finally {
      wrapper.unmount()
      vi.unstubAllGlobals()
    }
  })

  it('keeps the default manual rendering unchanged', () => {
    const wrapper = mount(Indicator, { props: { num: 100 } })
    expect(wrapper.props('autoFit')).toBe(false)
    expect(wrapper.find('.sm-component-indicator__content').attributes('style') ?? '').not.toContain('scale(')
    wrapper.unmount()
  })
})
