# Statarium

公開統計の時間的な変化を可視化し、Webと動画で楽しむプロジェクトです。

- [統合仕様書](specification/specification_v0.1.0.md)
- [ロードマップ](specification/roadmap.md)
- [現在地と次の作業](todo.md)
- [詳細設計](docs/design/README.md)
- [受入試験仕様](tests/受入試験仕様_v0.1.0.md)
- [作業報告](report/development-report.md)

初期構築段階です。実装、公開、受入試験はいずれも未実施です。

統計原本は `workspace/sources/` に保管します。原本は Git の追跡対象外です。

## ローカル試作

Node.js と Python 3 が必要です。リポジトリで `npm ci` を実行して依存関係を導入し、`npm start` の後に `http://127.0.0.1:8000/web/` を開きます。サーバーは Ctrl+C で終了します。`npm test` で自動試験を実行できます。

表示するデータは架空です。分類付き・欠損を含むデータの描画は未対応で、利用者からの動作確認を含む確認状況は[受入試験仕様](tests/受入試験仕様_v0.1.0.md)を参照してください。ローカルサーバーはリポジトリ内を配信するため、127.0.0.1 以外へ公開しないでください。

データ抽出・整形の試作手順は[制作手順](docs/design/データ抽出整形_手順.md)を参照してください。
