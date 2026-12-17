<?php
/* php tests/dec16.test.php — regression for Vanessa's Dec 16 extras-only day (1.0.7).
   1.0.6: every POST /extra on an extras-only day saved the set, then crashed with HTTP 500
   ("Cannot use object of type stdClass as array", data.php flags) before writing the outbox row.
   The app showed an error, so the set looked lost until a reload. */
define('ABSPATH', __DIR__ . '/');
define('ONIKO_FIT_DIR', dirname(__DIR__));
define('ONIKO_FIT_FILE', ONIKO_FIT_DIR . '/oniko-fit.php');
define('ONIKO_FIT_VERSION', '1.0.7');
function wp_strip_all_tags($s) { return trim(preg_replace('/<[^>]*>/', '', (string) $s)); }
function apply_filters($tag, $value) { return $value; }
function plugins_url($path, $file = '') { return 'https://example.test/' . ltrim((string) $path, '/'); }
function wp_json_encode($v) { return json_encode($v); }
function get_user_meta($uid, $key, $single = false) { return ''; }
class WP_Error { public function __construct($c, $m) {} }
require __DIR__ . '/../includes/data.php';
$pass = 0; $fail = 0;
function ok($c, $m) { global $pass, $fail; if ($c) $pass++; else { $fail++; echo "FAIL $m\n"; } }

$sets = [
    ['ex' => 'hip_thrust', 'set_no' => 1, 'reps' => 10, 'weight' => 65, 'warm' => false],
    ['ex' => 'hip_thrust', 'set_no' => 2, 'reps' => 7, 'weight' => 75, 'warm' => false],
    ['ex' => 'hip_thrust', 'set_no' => 3, 'reps' => 6, 'weight' => 75, 'warm' => false],
    ['ex' => 'hip_thrust', 'set_no' => 4, 'reps' => 8, 'weight' => 65, 'warm' => false],
    ['ex' => 'v_squat', 'set_no' => 1, 'reps' => 8, 'weight' => 114, 'warm' => false],
    ['ex' => 'calf_raise', 'set_no' => 1, 'reps' => 15, 'weight' => 114, 'warm' => false],
    ['ex' => 'hip_thrust', 'set_no' => 5, 'reps' => 15, 'weight' => 65, 'warm' => false],
    ['ex' => 'v_squat', 'set_no' => 2, 'reps' => 15, 'weight' => 104, 'warm' => false],
    ['ex' => 'hanging_leg_lift', 'set_no' => 1, 'reps' => 15, 'weight' => 0, 'warm' => false],
    ['ex' => 'hanging_leg_lift', 'set_no' => 2, 'reps' => 10, 'weight' => 0, 'warm' => false],
    ['ex' => 'back_extension', 'set_no' => 1, 'reps' => 25, 'weight' => 0, 'warm' => false],
    ['ex' => 'calf_raise', 'set_no' => 2, 'reps' => 25, 'weight' => 104, 'warm' => false],
];
$base = ['member' => 'Vanessa', 'date' => '2026-12-16', 'program' => 'extra', 'workout' => 'X', 'workout_id' => 'oniko-16',
    'revision' => 11, 'user_id' => 5, 'sets' => $sets, 'effort' => [], 'notes' => 'note', 'highlights' => []];

foreach ([['object empty', (object) []], ['object flags', (object) ['low_energy' => true]], ['array empty', []], ['missing', null]] as $case) {
    $rec = $base; if ($case[1] !== null) $rec['flags'] = $case[1];
    $err = null; $sum = '';
    try { $sum = oniko_fit_summary_text($rec); } catch (\Throwable $t) { $err = $t->getMessage(); }
    ok($err === null, 'summary survives flags as ' . $case[0] . ($err ? " ($err)" : ''));
    ok(strpos($sum, '- Hip thrusts (lb): 10 x 65; 7 x 75; 6 x 75; 8 x 65; 15 x 65') !== false, 'hip thrusts grouped in logged order (' . $case[0] . ')');
}
$rec = $base; $rec['flags'] = (object) ['joint_pain' => true];
ok(strpos(oniko_fit_summary_text($rec), 'joint pain') !== false, 'object flags still reported');
$rec = $base; $rec['effort'] = (object) ['v_squat' => 'Hard'];
ok(strpos(oniko_fit_summary_text($rec), 'effort: Hard') !== false, 'object effort still reported');

/* Out-of-order set_no within one exercise is listed in set order. */
$rec = $base; $rec['flags'] = [];
$rec['sets'] = [['ex' => 'calf_raise', 'set_no' => 2, 'reps' => 25, 'weight' => 104, 'warm' => false], ['ex' => 'calf_raise', 'set_no' => 1, 'reps' => 15, 'weight' => 114, 'warm' => false]];
ok(strpos(oniko_fit_summary_text($rec), '15 x 114; 25 x 104') !== false, 'sets of one exercise sorted by set_no');

$sum = oniko_fit_summary_text($base + ['flags' => []]);
foreach (['Hammer V-Squat (lb per side): 8 x 114; 15 x 104', 'Calf raises (lb): 15 x 114; 25 x 104', 'Hanging leg lifts (lb): 15 x 0; 10 x 0', 'Back extensions (lb): 25 x 0'] as $want) {
    ok(strpos($sum, $want) !== false, 'summary has ' . $want);
}
echo "dec16 tests: $pass passed, $fail failed\n";
exit($fail ? 1 : 0);
