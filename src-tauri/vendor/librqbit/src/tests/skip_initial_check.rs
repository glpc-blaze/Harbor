use std::{sync::Arc, time::Duration};

use bytes::Bytes;
use tempfile::TempDir;

use crate::{
    api::TorrentIdOrHash, create_torrent, tests::test_util::create_new_file_with_random_content,
    AddTorrent, AddTorrentOptions, CreateTorrentOptions, ManagedTorrent, Session, SessionOptions,
    SessionPersistenceConfig,
};

const FILE_LEN: usize = 2 * 1024 * 1024;

async fn session(cache: &TempDir) -> Arc<Session> {
    Session::new_with_opts(
        cache.path().to_path_buf(),
        SessionOptions {
            disable_dht: true,
            disable_dht_persistence: true,
            dht_config: None,
            persistence: Some(SessionPersistenceConfig::Json {
                folder: Some(cache.path().to_path_buf()),
            }),
            fastresume: true,
            listen_port_range: None,
            enable_upnp_port_forwarding: false,
            ..Default::default()
        },
    )
    .await
    .unwrap()
}

/// Adds the torrent the way a streaming add does: paused, without the initial check.
async fn add_for_streaming(session: &Arc<Session>, torrent: Bytes) -> Arc<ManagedTorrent> {
    let handle = session
        .add_torrent(
            AddTorrent::TorrentFileBytes(torrent),
            Some(AddTorrentOptions {
                overwrite: true,
                paused: true,
                skip_initial_check: true,
                ..Default::default()
            }),
        )
        .await
        .unwrap()
        .into_handle()
        .unwrap();
    tokio::time::timeout(Duration::from_secs(30), handle.wait_until_initialized())
        .await
        .unwrap()
        .unwrap();
    handle
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn skip_initial_check_keeps_data_already_on_disk() {
    let source = TempDir::with_prefix("rqbit_skip_check_source").unwrap();
    let movie = source.path().join("movie.bin");
    create_new_file_with_random_content(&movie, FILE_LEN);
    let torrent = create_torrent(
        &movie,
        CreateTorrentOptions {
            name: None,
            piece_length: Some(64 * 1024),
        },
    )
    .await
    .unwrap();
    let info_hash = torrent.info_hash();
    let torrent = torrent.as_bytes().unwrap();

    let cache = TempDir::with_prefix("rqbit_skip_check_cache").unwrap();
    let session = session(&cache).await;

    // A first play: nothing is cached, so there is nothing to check.
    let first = add_for_streaming(&session, torrent.clone()).await;
    assert_eq!(first.stats().progress_bytes, 0);

    // The player closes: the torrent leaves the session and its file stays. The file holds the
    // whole movie, as if the first play had downloaded it.
    drop(first);
    session
        .delete(TorrentIdOrHash::Hash(info_hash), false)
        .await
        .unwrap();
    std::fs::copy(&movie, cache.path().join("movie.bin")).unwrap();

    // Playing it again must use what is on disk instead of downloading it all again.
    let again = add_for_streaming(&session, torrent).await;
    let stats = again.stats();
    assert_eq!(stats.total_bytes, FILE_LEN as u64);
    assert_eq!(stats.progress_bytes, FILE_LEN as u64);
}
