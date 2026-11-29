<?php
/*
 * API tests: php tests/run_tests.php
 * Starts a server on a temporary database and sends real HTTP requests.
 */

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    exit;
}

$root = dirname(__DIR__);
$port = 8765;
$base = "http://127.0.0.1:$port";
$dbPath = sys_get_temp_dir() . '/campus-shuttle-test-' . getmypid() . '.sqlite';

/* ---------- start a test server ---------- */

$server = proc_open(
    [PHP_BINARY, '-S', "127.0.0.1:$port", '-t', "$root/public"],
    [0 => ['pipe', 'r'], 1 => ['file', '/dev/null', 'w'], 2 => ['file', '/dev/null', 'w']],
    $pipes,
    $root,
    array_merge(getenv(), ['SHUTTLE_DB' => $dbPath])
);

register_shutdown_function(function () use ($server, $dbPath): void {
    proc_terminate($server);
    @unlink($dbPath);
});

for ($i = 0; $i < 50 && !@fsockopen('127.0.0.1', $port); $i++) {
    usleep(100_000);
}

/* ---------- a tiny HTTP client with a cookie jar per "browser" ---------- */

final class Client
{
    private array $cookies = [];
    public string $csrf = '';

    public function __construct(private string $base) {}

    public function request(string $method, string $path, mixed $body = null, array $options = []): array
    {
        $headers = ['Accept: application/json'];
        if ($this->cookies) {
            $headers[] = 'Cookie: ' . implode('; ', array_map(
                fn($k, $v) => "$k=$v", array_keys($this->cookies), $this->cookies
            ));
        }
        // 'csrf' => null in $options means "send no token at all".
        $token = array_key_exists('csrf', $options) ? $options['csrf'] : $this->csrf;
        if ($method !== 'GET' && $token !== null) {
            $headers[] = 'X-CSRF-Token: ' . $token;
        }
        $content = null;
        if ($body !== null) {
            $headers[] = 'Content-Type: ' . ($options['type'] ?? 'application/json');
            $content = is_string($body) ? $body : json_encode($body);
        }

        $context = stream_context_create(['http' => [
            'method' => $method,
            'header' => implode("\r\n", $headers),
            'content' => $content,
            'ignore_errors' => true,
        ]]);
        $stream = fopen($this->base . $path, 'r', false, $context);
        $responseHeaders = stream_get_meta_data($stream)['wrapper_data'] ?? [];
        $raw = stream_get_contents($stream);
        fclose($stream);

        $status = 0;
        $setCookie = [];
        foreach ($responseHeaders as $line) {
            if (preg_match('#^HTTP/\S+ (\d{3})#', $line, $m)) {
                $status = (int) $m[1];
            }
            if (stripos($line, 'Set-Cookie:') === 0) {
                $setCookie[] = $line;
                [$pair] = explode(';', trim(substr($line, 11)));
                [$name, $value] = explode('=', $pair, 2);
                $this->cookies[$name] = $value;
            }
        }
        $json = json_decode((string) $raw, true);
        if (is_array($json) && isset($json['csrfToken'])) {
            $this->csrf = $json['csrfToken'];
        }
        return ['status' => $status, 'json' => $json, 'cookies' => $setCookie];
    }

    public function start(): void
    {
        $this->request('GET', '/api/session.php');
    }
}

/* ---------- test runner ---------- */

$results = [];

function check(string $name, bool $passed, string $detail = ''): void
{
    global $results;
    $results[] = $passed;
    printf("%s  %s%s\n", $passed ? "\e[32mPASS\e[0m" : "\e[31mFAIL\e[0m", $name, $detail !== '' ? "  ($detail)" : '');
}

$validTrip = [
    'label' => 'Monday lab',
    'from' => 'hajveri',
    'to' => 'seecs',
    'days' => ['mon', 'wed'],
    'mode' => 'arrive',
    'time' => '08:00',
    'early' => 5,
    'allowChanges' => true,
];

echo "\nCampus Shuttle API tests\n\n";

/* 1. Read: the network endpoint serves the seeded records */
$guest = new Client($base);
$r = $guest->request('GET', '/api/network.php');
check('Network JSON has 28 stops, 5 routes and 2 service days',
    $r['status'] === 200 && count($r['json']['stops']) === 28 && count($r['json']['routes']) === 5
    && count($r['json']['service']) === 2, "HTTP {$r['status']}");

/* 2. Unauthorized: no session */
$r = $guest->request('GET', '/api/trips.php');
check('Listing trips without signing in is refused (401)', $r['status'] === 401, "HTTP {$r['status']}");

/* 3. Invalid input: registration */
$alice = new Client($base);
$alice->start();
$r = $alice->request('POST', '/api/session.php', ['action' => 'register', 'name' => '', 'email' => 'not-an-email', 'password' => 'short']);
check('Registering with a blank name, bad email and short password fails (422)',
    $r['status'] === 422 && isset($r['json']['fields']['name'], $r['json']['fields']['email'], $r['json']['fields']['password']),
    "HTTP {$r['status']}");

$r = $alice->request('POST', '/api/session.php', ['action' => 'register', 'name' => 'Alice', 'email' => 'alice@example.com', 'password' => 'alice-password']);
$session = implode(' ', $r['cookies']);
check('Registering a valid account signs in (201)', $r['status'] === 201 && $r['json']['user']['name'] === 'Alice', "HTTP {$r['status']}");
check('Session cookie is HttpOnly and SameSite=Lax',
    stripos($session, 'httponly') !== false && stripos($session, 'samesite=lax') !== false);

/* 4. CSRF */
$r = $alice->request('POST', '/api/trips.php', $validTrip, ['csrf' => null]);
check('Creating a trip without the CSRF token is refused (403)', $r['status'] === 403, "HTTP {$r['status']}");
$r = $alice->request('POST', '/api/trips.php', $validTrip, ['csrf' => str_repeat('0', 64)]);
check('Creating a trip with a wrong CSRF token is refused (403)', $r['status'] === 403, "HTTP {$r['status']}");

/* 5. Invalid and missing input on trips */
$r = $alice->request('POST', '/api/trips.php', ['label' => '   ']);
check('Creating a trip with missing fields fails with a message per field (422)',
    $r['status'] === 422 && isset($r['json']['fields']['label'], $r['json']['fields']['from'], $r['json']['fields']['to'], $r['json']['fields']['days'], $r['json']['fields']['time']),
    "HTTP {$r['status']}, fields: " . implode(', ', array_keys($r['json']['fields'] ?? [])));

$r = $alice->request('POST', '/api/trips.php', ['to' => 'hajveri', 'days' => ['mon', 'sat'], 'time' => '25:99', 'early' => 45] + $validTrip);
check('Same start and destination, Saturday, 25:99 and 45 min early are all rejected (422)',
    $r['status'] === 422 && isset($r['json']['fields']['to'], $r['json']['fields']['days'], $r['json']['fields']['time'], $r['json']['fields']['early']),
    "HTTP {$r['status']}");

$r = $alice->request('POST', '/api/trips.php', ['days' => []] + $validTrip);
check('A trip with no days picked is rejected (422)', $r['status'] === 422 && isset($r['json']['fields']['days']), "HTTP {$r['status']}");

$r = $alice->request('POST', '/api/trips.php', ['days' => [['mon']]] + $validTrip);
check('A days list that is not plain text is rejected cleanly (422)', $r['status'] === 422 && isset($r['json']['fields']['days']), "HTTP {$r['status']}");

$r = $alice->request('POST', '/api/trips.php', ['from' => 'narnia'] + $validTrip);
check('A stop that does not exist is rejected (422)', $r['status'] === 422 && isset($r['json']['fields']['from']), "HTTP {$r['status']}");

$r = $alice->request('POST', '/api/trips.php', 'label=hello', ['type' => 'application/x-www-form-urlencoded']);
check('A body that is not JSON is refused (415)', $r['status'] === 415, "HTTP {$r['status']}");

/* 6. Create */
$r = $alice->request('POST', '/api/trips.php', $validTrip);
$tripId = $r['json']['trip']['id'] ?? 0;
check('Creating a valid trip works and saves its days (201)',
    $r['status'] === 201 && $tripId > 0 && $r['json']['trip']['days'] === ['mon', 'wed'], "HTTP {$r['status']}, id $tripId");

/* 7. Prepared statements: SQL in the label is stored as plain text */
$sneaky = "x'); DROP TABLE saved_trips; --";
$r = $alice->request('POST', '/api/trips.php', ['label' => $sneaky] + $validTrip);
$r2 = $alice->request('GET', '/api/trips.php');
check('SQL typed into a label is saved as text and the table survives',
    $r['status'] === 201 && $r['json']['trip']['label'] === $sneaky && $r2['status'] === 200 && count($r2['json']['trips']) === 2);

/* 8. Successful update */
$r = $alice->request('PUT', "/api/trips.php?id=$tripId", ['label' => 'Friday lab', 'days' => ['fri', 'tue', 'fri'], 'time' => '09:30'] + $validTrip);
$r2 = $alice->request('GET', "/api/trips.php?id=$tripId");
check('Updating my own trip works and the change is saved (200)',
    $r['status'] === 200 && $r2['json']['trip']['label'] === 'Friday lab' && $r2['json']['trip']['days'] === ['tue', 'fri']
    && $r2['json']['trip']['time'] === '09:30', "HTTP {$r['status']}");

$r = $alice->request('PUT', "/api/trips.php?id=$tripId", ['time' => '7 am'] + $validTrip);
check('Updating with an invalid time is rejected (422)', $r['status'] === 422 && isset($r['json']['fields']['time']), "HTTP {$r['status']}");

/* 9. Unauthorized: another student's trip */
$bob = new Client($base);
$bob->start();
$bob->request('POST', '/api/session.php', ['action' => 'register', 'name' => 'Bob', 'email' => 'bob@example.com', 'password' => 'bob-password']);

$r = $bob->request('GET', '/api/trips.php');
check("Bob's list does not include Alice's trips", $r['status'] === 200 && $r['json']['trips'] === []);

$r = $bob->request('PUT', "/api/trips.php?id=$tripId", ['label' => 'Hacked'] + $validTrip);
check("Bob cannot update Alice's trip (403)", $r['status'] === 403, "HTTP {$r['status']}");

$r = $bob->request('DELETE', "/api/trips.php?id=$tripId");
$r2 = $alice->request('GET', "/api/trips.php?id=$tripId");
check("Bob cannot delete Alice's trip (403) and it is unchanged",
    $r['status'] === 403 && $r2['json']['trip']['label'] === 'Friday lab', "HTTP {$r['status']}");

/* 10. Invalid operations */
$r = $alice->request('PUT', '/api/trips.php?id=abc', $validTrip);
check('A trip id that is not a number is rejected (400)', $r['status'] === 400, "HTTP {$r['status']}");

$r = $alice->request('DELETE', '/api/trips.php?id=99999');
check('Deleting a trip that does not exist gives 404', $r['status'] === 404, "HTTP {$r['status']}");

$r = $alice->request('PATCH', "/api/trips.php?id=$tripId", $validTrip);
check('An unsupported method is refused (405)', $r['status'] === 405, "HTTP {$r['status']}");

/* 11. Delete */
$r = $alice->request('DELETE', "/api/trips.php?id=$tripId");
$r2 = $alice->request('GET', "/api/trips.php?id=$tripId");
check('Deleting my own trip works, and it is gone afterwards', $r['status'] === 200 && $r2['status'] === 404,
    "HTTP {$r['status']} then {$r2['status']}");

/* 12. Sign in and out */
$alice->request('POST', '/api/session.php', ['action' => 'logout']);
$r = $alice->request('GET', '/api/trips.php');
check('After signing out, trips are private again (401)', $r['status'] === 401, "HTTP {$r['status']}");

$r = $alice->request('POST', '/api/session.php', ['action' => 'login', 'email' => 'alice@example.com', 'password' => 'wrong-password']);
check('Signing in with the wrong password is refused (401)', $r['status'] === 401, "HTTP {$r['status']}");

$r = $alice->request('POST', '/api/session.php', ['action' => 'login', 'email' => 'ALICE@example.com', 'password' => 'alice-password']);
check('Signing in with the right password works (email is not case-sensitive)', $r['status'] === 200, "HTTP {$r['status']}");

/* ---------- summary ---------- */

$passed = count(array_filter($results));
$total = count($results);
printf("\n%d of %d tests passed.\n\n", $passed, $total);
exit($passed === $total ? 0 : 1);
