use clap::{Parser, ValueEnum};
use std::net::SocketAddr;
use std::path::PathBuf;
use std::time::Duration;
use stepd_core::{BoxConfig, TransportMode};
use stepd_server::{api, engine::StepdRuntime, watchdog};
use stepd_storage::Storage;
use tracing_subscriber::{fmt, EnvFilter};

#[derive(Debug, Clone, Copy, ValueEnum)]
enum CliTransport {
    Ble,
    Simulator,
    Hybrid,
}

impl From<CliTransport> for TransportMode {
    fn from(v: CliTransport) -> Self {
        match v {
            CliTransport::Ble => TransportMode::Ble,
            CliTransport::Simulator => TransportMode::Simulator,
            CliTransport::Hybrid => TransportMode::Hybrid,
        }
    }
}

#[derive(Debug, Parser)]
#[command(name = "stepd-box", version, about = "StepD Box offline rehabilitation appliance daemon")]
struct Cli {
    #[arg(long, env = "STEPD_HOST", default_value = "127.0.0.1")]
    host: String,

    #[arg(long, env = "STEPD_PORT", default_value_t = 8080)]
    port: u16,

    #[arg(long, env = "STEPD_DATA_DIR", default_value = "./data")]
    data_dir: PathBuf,

    #[arg(long, env = "STEPD_ASSETS_DIR", default_value = "./assets")]
    assets_dir: PathBuf,

    #[arg(long, env = "STEPD_FRONTEND_DIR", default_value = "./frontend/dist")]
    frontend_dir: PathBuf,

    #[arg(long, env = "STEPD_MODELS_DIR", default_value = "./models")]
    models_dir: PathBuf,

    #[arg(long, env = "STEPD_TRANSPORT", value_enum, default_value_t = CliTransport::Hybrid)]
    transport: CliTransport,

    #[arg(long, env = "STEPD_JSON_LOGS", default_value_t = false)]
    json_logs: bool,
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let cli = Cli::parse();
    init_tracing(cli.json_logs);

    let config = BoxConfig {
        host: cli.host.clone(),
        port: cli.port,
        data_dir: cli.data_dir.clone(),
        assets_dir: cli.assets_dir.clone(),
        frontend_dir: cli.frontend_dir.clone(),
        models_dir: cli.models_dir.clone(),
        transport_mode: cli.transport.into(),
        auto_reconnect_ble: true,
    };

    let db_path = config.data_dir.join("stepd-box.sqlite");
    tracing::info!(
        version = env!("CARGO_PKG_VERSION"),
        db = %db_path.display(),
        assets = %config.assets_dir.display(),
        frontend = %config.frontend_dir.display(),
        transport = ?config.transport_mode,
        "Starting StepD Box daemon (100% offline standalone)"
    );

    let storage = Storage::open(&db_path)?;
    let runtime = StepdRuntime::new(config.clone(), storage)?;
    runtime.spawn_background_tasks().await;

    let app = api::build_router(runtime, config.assets_dir, config.frontend_dir);
    let addr: SocketAddr = format!("{}:{}", cli.host, cli.port).parse()?;
    let listener = tokio::net::TcpListener::bind(addr).await?;

    tracing::info!("StepD Box listening on http://{addr}");
    watchdog::notify("READY=1");

    // Background systemd watchdog heartbeat (10 s interval for WatchdogSec=30).
    tokio::spawn(async {
        let mut tick = tokio::time::interval(Duration::from_secs(10));
        loop {
            tick.tick().await;
            watchdog::notify("WATCHDOG=1");
        }
    });

    axum::serve(listener, app)
        .with_graceful_shutdown(shutdown_signal())
        .await?;

    watchdog::notify("STOPPING=1");
    tracing::info!("StepD Box shut down cleanly");
    Ok(())
}

fn init_tracing(json_logs: bool) {
    let filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("info,btleplug=warn,tower_http=info"));
    if json_logs {
        fmt().with_env_filter(filter).json().init();
    } else {
        fmt().with_env_filter(filter).compact().init();
    }
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };

    #[cfg(unix)]
    let terminate = async {
        if let Ok(mut sig) =
            tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        {
            sig.recv().await;
        }
    };

    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();

    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
}
