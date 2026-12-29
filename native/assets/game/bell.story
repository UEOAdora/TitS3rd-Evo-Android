# v0 chest, v1 delivered, v2 bell count, v3 conversations
:outdoors
add 3 1
if 1 1 thanked
if 0 1 reminder
say 1
end
:reminder
say 4
end
:treasure
if 0 1 empty
set 0 1
add 2 1
wait 0.14
say 2
end
:empty
say 3
end
:doorway
warp 1 0 2 3.14159
end
:return
warp 0 -5.5 -1.7 0
end
:indoors
add 3 1
if 1 1 thanked
if 2 1 deliver
say 7
end
:deliver
move -0.42 -1 0.22
wait 0.10
add 2 -1
set 1 1
say 5
jump finish
:thanked
say 6
:finish
end

:trial
# duration zoom yawSweep  heroFrom heroTo  companionFrom companionTo
stage 1.2 1.32 0.7 -2.3 0.65 -1.1 0.2 2.4 -0.7 1.2 -0.2
fade 1 0.32
battle
fade 0 0.32
end

