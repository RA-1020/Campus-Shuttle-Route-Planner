<?php
/*
 * Shared setup for every PHP file: database, session, CSRF and JSON helpers.
 */

declare(strict_types=1);

require __DIR__ . '/seeder.php';
require __DIR__ . '/validation.php';

const SESSION_NAME = 'shuttle_session';

/* ---------- database ---------- */

// One PDO connection per request. Creates and seeds the database on first run.
function db(): PDO
{
    static $pdo = null;
    if ($pdo !== null) {
        return $pdo;
    }

    $path = getenv('SHUTTLE_DB') ?: dirname(__DIR__) . '/database/campus.sqlite';
    $isNew = !file_exists($path);

    $pdo = new PDO('sqlite:' . $path, null, null, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    $pdo->exec('PRAGMA foreign_keys = ON');
    $pdo->exec('PRAGMA busy_timeout = 3000');

    if ($isNew) {
        seed_database($pdo);
    }
    return $pdo;
}

/* ---------- session ---------- */

function start_session(): void
{
    if (session_status() === PHP_SESSION_ACTIVE) {
        return;
    }
    session_name(SESSION_NAME);
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'httponly' => true,              // JavaScript cannot read the cookie
        'samesite' => 'Lax',             // not sent on cross-site POSTs
        'secure' => !empty($_SERVER['HTTPS']),
    ]);
    session_start();
}

function current_user(): ?array
{
    start_session();
    $id = $_SESSION['user_id'] ?? null;
    if (!is_int($id)) {
        return null;
    }
    $stmt = db()->prepare('SELECT id, name, email FROM users WHERE id = ?');
    $stmt->execute([$id]);
    $user = $stmt->fetch();
    return $user ?: null;
}

function require_user(): array
{
    $user = current_user();
    if ($user === null) {
        json_error(401, 'Sign in to see and save your trips.');
    }
    return $user;
}

/* ---------- CSRF ---------- */

// One token per session, sent back in the X-CSRF-Token header.
function csrf_token(): string
{
    start_session();
    if (empty($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }
    return $_SESSION['csrf_token'];
}

function rotate_csrf_token(): string
{
    start_session();
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    return $_SESSION['csrf_token'];
}

function require_csrf(): void
{
    $sent = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? '';
    if (!is_string($sent) || $sent === '' || !hash_equals(csrf_token(), $sent)) {
        json_error(403, 'Your session has expired. Reload the page and try again.');
    }
}

/* ---------- requests and responses ---------- */

function request_method(): string
{
    return strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
}

function allow_methods(array $methods): void
{
    if (!in_array(request_method(), $methods, true)) {
        header('Allow: ' . implode(', ', $methods));
        json_error(405, 'This request type is not supported here.');
    }
}

// Reads a JSON request body. Anything else is refused.
function read_json_body(): array
{
    $type = $_SERVER['CONTENT_TYPE'] ?? '';
    if (stripos($type, 'application/json') !== 0) {
        json_error(415, 'Send the request as JSON.');
    }
    $raw = file_get_contents('php://input');
    if (strlen($raw) > 10_000) {
        json_error(413, 'The request is too large.');
    }
    $data = json_decode($raw, true);
    if (!is_array($data) || array_is_list($data) && $data !== []) {
        json_error(400, 'The request body is not valid JSON.');
    }
    return $data;
}

function json_response(int $status, mixed $data): never
{
    http_response_code($status);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store');
    header('X-Content-Type-Options: nosniff');
    // HEX flags encode < > & ' " so the JSON is safe even if dropped into HTML.
    echo json_encode($data, JSON_HEX_TAG | JSON_HEX_AMP | JSON_HEX_APOS | JSON_HEX_QUOT | JSON_UNESCAPED_UNICODE);
    exit;
}

function json_error(int $status, string $message, array $fields = []): never
{
    $body = ['error' => $message];
    if ($fields) {
        $body['fields'] = $fields;
    }
    json_response($status, $body);
}

// Any unexpected failure becomes a plain 500 without leaking details.
function api_guard(): void
{
    set_exception_handler(function (Throwable $error): void {
        error_log('[campus-shuttle] ' . $error);
        json_error(500, 'Something went wrong on the server. Try again in a moment.');
    });
}

/* ---------- HTML output ---------- */

// Encode text for HTML output.
function e(?string $text): string
{
    return htmlspecialchars($text ?? '', ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}
