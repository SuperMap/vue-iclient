import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const unset = vi.fn()

vi.mock('interactjs', () => {
  const interact = Object.assign(
    () => ({ draggable: () => ({}), unset }),
    { modifiers: { restrict: () => ({}) } }
  )
  return { default: interact, modifiers: interact.modifiers }
})

import TimeSlider from '../time-slider.vue'

const timestamps = [1599810915, 1599810920, 1599810925]
const flush = () => new Promise(resolve => setTimeout(resolve, 0))
const trackElement = {
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  offsetWidth: 400
}

describe('SmTimeSlider', () => {
  beforeEach(() => {
    vi.spyOn(document, 'getElementsByClassName').mockImplementation(
      () => [trackElement] as unknown as HTMLCollectionOf<Element>
    )
  })
  it('renders the shared time slider root and duration labels', async () => {
    const wrapper = mount(TimeSlider, { props: { duration: 5000 } })
    await flush()

    expect(wrapper.find('.sm-component-time-slider').exists()).toBe(true)
    expect(wrapper.find('.sm-start-node').text()).toBe('00:00:00')
    expect(wrapper.find('.sm-end-node').text()).toBe('00:00:05')
    wrapper.unmount()
  })

  it('keeps the Vue2 defaultPostion prop and emits its initial time', async () => {
    const wrapper = mount(TimeSlider, { props: { duration: 10000, defaultPostion: '50%' } })
    await flush()

    expect((wrapper.find('.sm-load-progress').element as HTMLElement).style.width).toBe('50%')
    await wrapper.setProps({ defaultPostion: '75%' })
    const events = wrapper.emitted('timeplayerchanged') || []
    expect(events[events.length - 1][0]).toMatchObject({ currentDuration: 7500 })
    wrapper.unmount()
  })

  it('formats data labels with the MapDashboard formatter string', async () => {
    const wrapper = mount(TimeSlider, {
      props: { data: timestamps, formatter: 'MM-DD HH:mm:ss' }
    })
    await flush()

    expect(wrapper.find('.sm-start-node').text()).toBe('09-11 15:55:15')
    expect(wrapper.find('.sm-end-node').text()).toBe('09-11 15:55:25')
    wrapper.unmount()
  })

  it('formats millisecond timestamps and date strings without Invalid Date', async () => {
    const byMillis = mount(TimeSlider, {
      props: { data: [1599810915000, 1599810925000], formatter: 'MM-DD HH:mm:ss' }
    })
    await flush()
    expect(byMillis.find('.sm-start-node').text()).toBe('09-11 15:55:15')
    expect(byMillis.find('.sm-end-node').text()).toBe('09-11 15:55:25')
    byMillis.unmount()

    const byString = mount(TimeSlider, {
      props: { data: ['2020-09-11 15:55:15', '2020-09-11 15:55:25'], formatter: 'MM-DD HH:mm:ss' }
    })
    await flush()
    expect(byString.find('.sm-start-node').text()).toBe('09-11 15:55:15')
    expect(byString.find('.sm-end-node').text()).toBe('09-11 15:55:25')
    byString.unmount()

    const byFullWidth = mount(TimeSlider, {
      props: { data: ['12-01 17：51：00', '12-01 18：06：00'], formatter: 'MM-DD HH:mm:ss' }
    })
    await flush()
    expect(byFullWidth.find('.sm-start-node').text()).toBe('12-01 17:51:00')
    expect(byFullWidth.find('.sm-end-node').text()).toBe('12-01 18:06:00')
    byFullWidth.unmount()
  })

  it('falls back to the raw value when the time point cannot be parsed', async () => {
    const wrapper = mount(TimeSlider, {
      props: { data: ['invalid-time', '2020-09-11 15:55:25'], formatter: 'MM-DD HH:mm:ss' }
    })
    await flush()
    expect(wrapper.find('.sm-start-node').text()).toBe('invalid-time')
    expect(wrapper.find('.sm-start-node').text()).not.toContain('Invalid Date')
    wrapper.unmount()
  })

  it('advances the progress bar while playing', async () => {
    const wrapper = mount(TimeSlider, { props: { duration: 5000, playInterval: 3000 } })
    await flush()

    try {
      vi.useFakeTimers()
      const width = () => parseFloat((wrapper.find('.sm-load-progress').element as HTMLElement).style.width)
      const before = width()
      await wrapper.find('.sm-play-control').trigger('click')
      await vi.advanceTimersByTimeAsync(500)
      await wrapper.vm.$nextTick()

      expect(width()).toBeGreaterThan(before)
    } finally {
      wrapper.unmount()
      vi.useRealTimers()
    }
  })

  it('moves the round thumb via a dedicated style node as playback advances', async () => {
    const wrapper = mount(TimeSlider, { props: { duration: 5000, playInterval: 3000 } })
    await flush()

    const styleNode = () => document.querySelector('style[data-sm-time-slider]') as HTMLStyleElement | null
    const thumbLeft = () => {
      const css = styleNode()?.textContent || ''
      const match = css.match(/::before\s*\{\s*left:\s*([\d.]+)%/)
      return match ? parseFloat(match[1]) : 0
    }

    try {
      vi.useFakeTimers()
      const before = thumbLeft()
      await wrapper.find('.sm-play-control').trigger('click')
      await vi.advanceTimersByTimeAsync(500)
      await wrapper.vm.$nextTick()

      expect(styleNode()).not.toBeNull()
      expect(thumbLeft()).toBeGreaterThan(before)
    } finally {
      wrapper.unmount()
      vi.useRealTimers()
    }
    expect(styleNode()).toBeNull()
  })

  it.each([
    ['seconds', [1599810915, 1599810920, 1599810925], 1599810915000],
    ['milliseconds', [1599810915000, 1599810920000, 1599810925000], 1599810915000],
    ['date strings', ['2020-09-11 15:55:15', '2020-09-11 15:55:20', '2020-09-11 15:55:25'], 1599810915000],
    ['full-width colons with no year', ['12-01 17：51：00', '12-01 17：52：00', '12-01 17：53：00'], 1007200260000]
  ])('advances progress while playing %s data and emits an absolute timestamp', async (_label, data, firstTs) => {
    const wrapper = mount(TimeSlider, {
      props: { data, formatter: 'MM-DD HH:mm:ss', playInterval: 3000 }
    })
    await flush()

    try {
      vi.useFakeTimers()
      const width = () => parseFloat((wrapper.find('.sm-load-progress').element as HTMLElement).style.width)
      const before = width()
      await wrapper.find('.sm-play-control').trigger('click')
      await vi.advanceTimersByTimeAsync(500)
      await wrapper.vm.$nextTick()

      expect(width()).toBeGreaterThan(before)
      const events = wrapper.emitted('timeplayerchanged') || []
      const last = events[events.length - 1][0] as { currentTimeStamp: number }
      expect(last.currentTimeStamp).toBeGreaterThan(firstTs)
    } finally {
      wrapper.unmount()
      vi.useRealTimers()
    }
  })

  it('emits the play state as the second listener argument', async () => {
    const wrapper = mount(TimeSlider, { props: { duration: 5000 } })
    await flush()

    await wrapper.find('.sm-play-control').trigger('click')
    const events = wrapper.emitted('timeplayerplaychanged') || []
    expect(events[events.length - 1][0]).toBe(true)
    wrapper.unmount()
    expect(unset).toHaveBeenCalled()
  })
})
