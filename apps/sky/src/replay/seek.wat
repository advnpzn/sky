;; Run wat2wasm src/replay/seek.wat -o src/replay/seek.wasm to regenerate.
;; All memory belongs to one playback window. Times and slots are unsigned.
;; [time, aircraft slot] per point | result pointer per slot | point indices
(module
  (memory (export "memory") 1)
  (func (export "seek") (param $n i32) (param $slots i32) (param $since i32) (param $ts i32) (result i32)
    (local $table i32) (local $pos i32) (local $upper i32) (local $mid i32)
    (local $length i32) (local $slot i32) (local $entry i32) (local $output i32)
    (local.set $table (i32.shl (local.get $n) (i32.const 3)))
    (local.set $output (i32.add (local.get $table) (i32.shl (local.get $slots) (i32.const 2))))
    (memory.fill (local.get $table) (i32.const 0) (i32.shl (local.get $slots) (i32.const 2)))

    ;; Lower bound of the inclusive 60-second lookback in the sorted archive.
    (local.set $upper (local.get $n))
    (block $found
      (loop $find
        (br_if $found (i32.ge_u (local.get $pos) (local.get $upper)))
        (local.set $mid (i32.shr_u (i32.add (local.get $pos) (local.get $upper)) (i32.const 1)))
        (if (i32.lt_u (i32.load (i32.shl (local.get $mid) (i32.const 3))) (local.get $since))
          (then (local.set $pos (i32.add (local.get $mid) (i32.const 1))))
          (else (local.set $upper (local.get $mid))))
        (br $find)))

    ;; Preserve first-encounter order while replacing each slot's last observation.
    (block $done
      (loop $scan
        (br_if $done (i32.ge_u (local.get $pos) (local.get $n)))
        (br_if $done (i32.gt_u (i32.load (i32.shl (local.get $pos) (i32.const 3))) (local.get $ts)))
        (local.set $slot (i32.add (local.get $table)
          (i32.shl (i32.load offset=4 (i32.shl (local.get $pos) (i32.const 3))) (i32.const 2))))
        (local.set $entry (i32.load (local.get $slot)))
        (if (i32.eqz (local.get $entry))
          (then
            (local.set $entry (i32.add (local.get $output) (i32.shl (local.get $length) (i32.const 2))))
            (i32.store (local.get $slot) (local.get $entry))
            (local.set $length (i32.add (local.get $length) (i32.const 1)))))
        (i32.store (local.get $entry) (local.get $pos))
        (local.set $pos (i32.add (local.get $pos) (i32.const 1)))
        (br $scan)))
    (local.get $length)))
