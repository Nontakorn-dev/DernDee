import { useEffect, useRef, useState } from 'react'
import { getSensorHub } from '@shared/sensor/sensorService.js'

const REFRESH_MS = 1000
const whole = (summary) => summary

// Live sensor status. `select` picks what the component needs from the hub summary; return a
// primitive (a count, a boolean) and the component re-renders only when that value changes.
// Re-read on every hub change and once a second, because "live" (data within the last second)
// changes without a hub event.
export function useSensorSummary(select = whole) {
  const hub = getSensorHub()
  const selectRef = useRef(select)
  selectRef.current = select
  const [value, setValue] = useState(() => select(hub.summary()))

  useEffect(() => {
    const refresh = () => setValue(selectRef.current(hub.summary()))
    refresh()
    const off = hub.onChange(refresh)
    const timer = setInterval(refresh, REFRESH_MS)
    return () => {
      off()
      clearInterval(timer)
    }
  }, [hub])

  return value
}
