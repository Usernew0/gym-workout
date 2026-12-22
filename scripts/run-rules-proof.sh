#!/bin/bash
# Start the Firestore emulator jar, wait for it, run the rules proof, stop it.
cd /workspace/gym-workout || exit 1
JAR=$(ls /tmp/fse/emu-*.jar 2>/dev/null | head -1)
if [ -z "$JAR" ]; then echo "no emulator jar in /tmp/fse"; exit 1; fi
java -jar "$JAR" --host=127.0.0.1 --port=8090 > /tmp/emu.log 2>&1 &
EMU_PID=$!
UP=0
for i in $(seq 1 "${1:-60}"); do
  if curl -s -o /dev/null "http://127.0.0.1:8090/"; then UP=1; echo "emulator up after ${i}s"; break; fi
  sleep 1
done
if [ "$UP" != "1" ]; then echo "emulator did not come up"; tail -20 /tmp/emu.log; kill $EMU_PID 2>/dev/null; exit 1; fi
npx tsx scripts/workout-plans-rules-proof.ts
RC=$?
kill $EMU_PID 2>/dev/null
wait $EMU_PID 2>/dev/null
exit $RC
