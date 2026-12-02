use std::time::Duration;
use stepd_core::SensorConnectionState;

/// Pure deterministic exponential backoff state machine for BLE auto-reconnection.
#[derive(Debug, Clone)]
pub struct ReconnectPolicy {
    pub initial_delay: Duration,
    pub max_delay: Duration,
    pub stale_timeout: Duration,
    pub attempts: u32,
}

impl Default for ReconnectPolicy {
    fn default() -> Self {
        Self {
            initial_delay: Duration::from_secs(1),
            max_delay: Duration::from_secs(15),
            stale_timeout: Duration::from_millis(2500),
            attempts: 0,
        }
    }
}

impl ReconnectPolicy {
    pub fn on_connected(&mut self) {
        self.attempts = 0;
    }

    pub fn next_backoff(&mut self) -> Duration {
        let shift = self.attempts.min(5);
        self.attempts = self.attempts.saturating_add(1);
        let secs = self.initial_delay.as_secs().saturating_mul(1u64 << shift);
        Duration::from_secs(secs).min(self.max_delay)
    }

    pub fn is_stale(&self, now_ms: u64, last_seen_ms: Option<u64>, state: SensorConnectionState) -> bool {
        if !matches!(
            state,
            SensorConnectionState::Connected | SensorConnectionState::Streaming
        ) {
            return false;
        }
        let Some(last) = last_seen_ms else {
            return false;
        };
        now_ms.saturating_sub(last) >= self.stale_timeout.as_millis() as u64
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn backoff_grows_exponentially_and_resets_on_connect() {
        let mut p = ReconnectPolicy::default();
        assert_eq!(p.next_backoff(), Duration::from_secs(1));
        assert_eq!(p.next_backoff(), Duration::from_secs(2));
        assert_eq!(p.next_backoff(), Duration::from_secs(4));
        assert_eq!(p.next_backoff(), Duration::from_secs(8));
        assert_eq!(p.next_backoff(), Duration::from_secs(15));
        assert_eq!(p.next_backoff(), Duration::from_secs(15));

        p.on_connected();
        assert_eq!(p.attempts, 0);
        assert_eq!(p.next_backoff(), Duration::from_secs(1));
    }

    #[test]
    fn stale_detection_triggers_after_timeout() {
        let p = ReconnectPolicy::default();
        assert!(!p.is_stale(3000, Some(1000), SensorConnectionState::Streaming));
        assert!(p.is_stale(3500, Some(1000), SensorConnectionState::Streaming));
        assert!(!p.is_stale(9000, Some(1000), SensorConnectionState::Disconnected));
    }
}
