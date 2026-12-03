<?php
/* php tests/extras.test.php — extra-exercise helpers and summary text (no WordPress needed). */
define('ABSPATH', __DIR__ . '/');
define('ONIKO_FIT_DIR', dirname(__DIR__));
define('ONIKO_FIT_FILE', ONIKO_FIT_DIR . '/oniko-fit.php');
define('ONIKO_FIT_VERSION', '1.0.6');

function wp_strip_all_tags($s) { return trim(preg_replace('/<[^>]*>/', '', (string) $s)); }
function apply_filters($tag, $value) { return $value; }
function plugins_url($path, $file = '') { return 'https://example.test/' . ltrim((string) $path, '/'); }
function wp_json_encode($v) { return json_encode($v); }

$GLOBALS['_meta'] = [];
function get_user_meta($uid, $key, $single = false) {
    return $GLOBALS['_meta'][(int) $uid][$key] ?? '';
}
function update_user_meta($uid, $key, $val) {
    $GLOBALS['_meta'][(int) $uid][$key] = $val;
    return true;
}

class WP_Error {
    public $code;
    public $message;
    public function __construct($code, $message) { $this->code = $code; $this->message = $message; }
}

require __DIR__ . '/../includes/data.php';

$pass = 0;
$fail = 0;
function eq($a, $b, $m) {
    global $pass, $fail;
    if ($a === $b) $pass++;
    else { $fail++; echo "FAIL $m (got " . var_export($a, true) . ", want " . var_export($b, true) . ")\n"; }
}
function ok($c, $m) {
    global $pass, $fail;
    if ($c) $pass++;
    else { $fail++; echo "FAIL $m\n"; }
}

eq(oniko_fit_is_main_program('gym') && oniko_fit_is_main_program('home') && !oniko_fit_is_main_program('extra') && !oniko_fit_is_main_program(''), true, 'is_main_program only gym/home');
eq(oniko_fit_norm_name('  Hanging  Knee  Raises '), 'hanging knee raises', 'norm_name collapses punctuation and case');
eq(oniko_fit_custom_id('Hanging Knee Raises'), 'c_hanging_knee_raises', 'custom_id slug');
eq(strlen(oniko_fit_custom_id(str_repeat('ab ', 20))), 32, 'custom_id stays within the 32-char ex column');

ok(oniko_fit_is_extra_ex('plank') && oniko_fit_is_extra_ex('hip_thrust') && oniko_fit_is_extra_ex('c_hanging_knee_raises'), 'catalog extras and c_ ids are extras');
ok(oniko_fit_is_extra_ex('glute_bridge'), 'glute_bridge is on the extras chip list');
ok(!oniko_fit_is_extra_ex('iso_bench') && !oniko_fit_is_extra_ex('v_squat'), 'main lifts are not extras');

$hit = oniko_fit_remember_custom(7, 'Planks', 'load');
ok(is_array($hit) && ($hit['id'] ?? '') === 'plank' && empty($hit['custom']), 'typing Planks matches the catalog, not a new custom');
eq(get_user_meta(7, 'oniko_fit_custom_ex', true), '', 'catalog match does not write user meta');

$typed = oniko_fit_remember_custom(7, 'Hanging Knee Raises', 'load');
ok(is_array($typed) && ($typed['id'] ?? '') === 'c_hanging_knee_raises' && !empty($typed['custom']) && empty($typed['existing']), 'typed name is remembered as a new custom');
$again = oniko_fit_remember_custom(7, 'hanging knee raises', 'time');
ok(is_array($again) && $again['id'] === $typed['id'] && !empty($again['existing']) && $again['kind'] === 'load', 'same typed name reuses the saved chip and keeps its kind');

$rec = [
    'member' => 'Member',
    'date' => '2026-11-20',
    'program' => 'extra',
    'workout' => 'X',
    'workout_id' => 'w-20',
    'revision' => 1,
    'user_id' => 7,
    'sets' => [
        ['ex' => 'plank', 'set_no' => 1, 'reps' => 45, 'secs' => 45, 'weight' => 0, 'warm' => false],
        ['ex' => 'c_hanging_knee_raises', 'set_no' => 1, 'reps' => 12, 'weight' => 0, 'warm' => false],
    ],
    'effort' => [],
    'flags' => [],
    'notes' => '',
    'highlights' => [],
];
$sum = oniko_fit_summary_text($rec);
ok(strpos($sum, 'Program: EXTRA X') !== false, 'summary names an extras-only session');
ok(strpos($sum, 'Planks') !== false && strpos($sum, '45 sec') !== false, 'summary formats a timed plank in seconds');
ok(strpos($sum, 'Hanging Knee Raises') !== false && strpos($sum, '12 x 0') !== false, 'summary includes a remembered custom by name');

echo "extras tests: $pass passed, $fail failed\n";
exit($fail ? 1 : 0);
