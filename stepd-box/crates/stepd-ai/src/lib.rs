//! 100% Offline AI Inference & Clinical Coaching Engine for StepD Box.
//!
//! Replaces all cloud Gemini Live / Supabase Edge Function dependencies with:
//! 1. Local JSON-parameterized clinical gait risk inference model (`GaitRiskModel`)
//!    running in sub-millisecond pure Rust (zero network, zero GPU required).
//! 2. Deterministic offline coaching orchestrator (`OfflineCoachOrchestrator`) emitting
//!    timed Thai & English cues paired with local prerecorded Avatar clips.
//! 3. Offline clinical post-session recap generator (`generate_session_recap`).

pub mod coach;
pub mod model;
pub mod recap;

pub use coach::*;
pub use model::*;
pub use recap::*;
