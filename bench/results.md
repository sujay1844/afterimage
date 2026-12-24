### Recorder size

|  | This project | rrweb |
|---|---:|---:|
| Minified | 19.6 KB | 188 KB |
| Gzipped | 7.6 KB | 57.8 KB |

### Time taken from the page

|  | Without recording | This project adds | rrweb adds |
|---|---:|---:|---:|
| First snapshot of 9,000 nodes |  | 17 ms | 26 ms |
| Add 1,000 rows | 1.9 ms | 15 ms | 27 ms |
| Shuffle 1,000 rows | 21 ms | 5.9 ms | 35 ms |
| Change 3,000 texts | 11 ms | 5.4 ms | 3.4 ms |
| Toggle 1,000 classes, twice | 1.0 ms | 3.1 ms | 1.8 ms |
| Replace all rows | 15 ms | 14 ms | 27 ms |

### Data sent, gzipped

|  | This project | rrweb |
|---|---:|---:|
| First snapshot of 9,000 nodes | 40.0 KB | 40.4 KB |
| Add 1,000 rows | 42.9 KB | 71.3 KB |
| Shuffle 1,000 rows | 9.2 KB | 80.3 KB |
| Change 3,000 texts | 14.9 KB | 15.3 KB |
| Toggle 1,000 classes, twice | 3.0 KB | 3.2 KB |
| Replace all rows | 45.5 KB | 76.9 KB |

### Jumping around in a ten-minute session

|  | Typical jump | Slowest jump | Sent by the browser, gzipped |
|---|---:|---:|---:|
| This project | 21 ms | 28 ms | 70.5 KB |
| rrweb | 33 ms | 56 ms | 78.3 KB |
| rrweb with checkpoints | 46 ms | 52 ms | 553 KB |

Measured with `pnpm bench` on Apple M4 Pro, darwin arm64, Chrome 159.0.8154.113, against rrweb 2.4.2. Times are medians of 9 runs.
