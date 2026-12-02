//! First-principles biomechanics & gait analysis engine for StepD Box (MG24 sensor stack).
//!
//! Feeds:
//! - Free Walk: Butterworth-filtered negative-HS gait event detection, variable-dt ZUPT
//!   integration, bilateral Robinson Symmetry Index, stride-time CV%, and 5m walkway tracker.
//! - StepD Muscle Games: per-segment signed tilt (`trunk`, `thighL/R`, `shankL/R`, `footL/R`),
//!   2D trunk lean vector (`[side_deg, fwd_deg]`), and optional Force Plate L/R loading.

pub mod event_detector;
pub mod integrator;
pub mod processor;
pub mod realtime_step;
pub mod walkway;

pub use event_detector::*;
pub use integrator::*;
pub use processor::*;
pub use realtime_step::*;
pub use walkway::*;
