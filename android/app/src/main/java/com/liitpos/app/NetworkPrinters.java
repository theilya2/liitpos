package com.liitpos.app;

import java.io.OutputStream;
import java.net.ConnectException;
import java.net.InetSocketAddress;
import java.net.NoRouteToHostException;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONObject;

/**
 * Network ESC/POS output: the same raster as USB, sent over a raw TCP socket
 * (port 9100 on most thermal printers). Jobs to one address run one at a time,
 * because most printers accept a single connection.
 */
final class NetworkPrinters {
    private static final int CONNECT_TIMEOUT_MS = 4000;
    private static final int WRITE_TIMEOUT_MS = 10000;

    private final UsbPrinters.Emitter emitter;
    private final Map<String, Object> locks = new HashMap<>();

    NetworkPrinters(UsbPrinters.Emitter emitter) {
        this.emitter = emitter;
    }

    void printAsync(String json) {
        new Thread(() -> {
            String id = "";
            try {
                JSONObject job = new JSONObject(json == null ? "{}" : json);
                id = job.optString("id", "");
                String host = job.optString("host", "").trim();
                int port = job.optInt("port", 9100);
                if (!validTarget(host, port)) {
                    emit("liitpos-print", id, "fallback", "error");
                    return;
                }
                byte[] payload = ReceiptBitmap.encode(job);
                String reason = send(host, port, payload);
                emit("liitpos-print", id, reason.equals("ok") ? "network" : "fallback", reason);
            } catch (Exception error) {
                android.util.Log.e("Liitpos", "network print failed", error);
                emit("liitpos-print", id, "fallback", "error");
            }
        }).start();
    }

    void pulseAsync(String json) {
        new Thread(() -> {
            String id = "";
            try {
                JSONObject job = new JSONObject(json == null ? "{}" : json);
                id = job.optString("id", "");
                String host = job.optString("host", "").trim();
                int port = job.optInt("port", 9100);
                byte[] payload = new byte[] {0x1b, 0x40, 0x1b, 0x70, 0x00, 0x19, (byte) 0xfa};
                boolean sent = validTarget(host, port) && "ok".equals(send(host, port, payload));
                emit("liitpos-drawer", id, sent ? "sent" : "unavailable", "");
            } catch (Exception error) {
                emit("liitpos-drawer", id, "unavailable", "");
            }
        }).start();
    }

    private static boolean validTarget(String host, int port) {
        return !host.isEmpty() && host.length() <= 253 && port >= 1 && port <= 65535 && host.matches("[A-Za-z0-9.-]+");
    }

    private Object lockFor(String key) {
        synchronized (locks) {
            Object lock = locks.get(key);
            if (lock == null) {
                lock = new Object();
                locks.put(key, lock);
            }
            return lock;
        }
    }

    /** "ok", or why it failed: offline, refused, timeout or error. */
    private String send(String host, int port, byte[] payload) {
        synchronized (lockFor(host + ":" + port)) {
            Socket socket = new Socket();
            try {
                socket.setSoTimeout(WRITE_TIMEOUT_MS);
                socket.connect(new InetSocketAddress(host, port), CONNECT_TIMEOUT_MS);
                OutputStream out = socket.getOutputStream();
                int offset = 0;
                while (offset < payload.length) {
                    int length = Math.min(4096, payload.length - offset);
                    out.write(payload, offset, length);
                    offset += length;
                }
                out.flush();
                // Let the printer drain its buffer before the socket closes.
                Thread.sleep(150);
                return "ok";
            } catch (SocketTimeoutException error) {
                return "timeout";
            } catch (ConnectException error) {
                String message = error.getMessage() == null ? "" : error.getMessage();
                return message.toLowerCase(java.util.Locale.ROOT).contains("refused") ? "refused" : "offline";
            } catch (NoRouteToHostException | UnknownHostException error) {
                return "offline";
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
                return "error";
            } catch (Exception error) {
                android.util.Log.e("Liitpos", "network printer " + host + ":" + port, error);
                return "error";
            } finally {
                try {
                    socket.close();
                } catch (Exception ignored) {
                    /* already closed */
                }
            }
        }
    }

    private void emit(String event, String id, String status, String reason) {
        try {
            JSONObject detail = new JSONObject();
            detail.put("id", id);
            detail.put("status", status);
            if (!reason.isEmpty()) detail.put("reason", reason);
            emitter.emit(event, detail.toString());
        } catch (Exception ignored) {
            /* the page treats a missing event as a failure */
        }
    }
}
