-- 006_dsa_starter_code_cleanup.sql
-- Replaces leaked working solutions in 001_dsa_runner.sql starter_code with clean stdin/stdout TODO stubs.
-- Idempotent: only updates starter_code for the three originally seeded problems.

UPDATE coding_questions
SET starter_code = $json${
  "javascript": "const fs = require(\"fs\");\nconst data = fs.readFileSync(0, \"utf8\").trim().split(/\\s+/).filter(Boolean).map(Number);\nconst n = data.length ? data[0] : 0;\nconst nums = data.slice(1, n + 1);\nconst target = data[n + 1];\n\nfunction twoSum(nums, target) {\n  // TODO: return [i, j] (i < j) whose values add up to target\n  return [];\n}\n\nconst ans = twoSum(nums, target);\nconsole.log(Array.isArray(ans) ? ans.join(\" \") : \"\");\n",
  "python": "import sys\n\ndef two_sum(nums, target):\n    # TODO: return [i, j] (i < j) whose values add up to target\n    return []\n\ndata = list(map(int, sys.stdin.read().split()))\nn = data[0] if data else 0\nnums = data[1:n + 1]\ntarget = data[n + 1] if len(data) > n + 1 else 0\nans = two_sum(nums, target)\nprint(\" \".join(map(str, ans)))\n"
}$json$::jsonb
WHERE slug = 'two-sum';

UPDATE coding_questions
SET starter_code = $json${
  "javascript": "const fs = require(\"fs\");\nconst s = fs.readFileSync(0, \"utf8\").trim();\n\nfunction isValid(s) {\n  // TODO: return true if all brackets close in matching nested order, else false\n  return false;\n}\n\nconsole.log(isValid(s) ? \"true\" : \"false\");\n",
  "python": "import sys\n\ndef is_valid(s):\n    # TODO: return True if all brackets close in matching nested order, else False\n    return False\n\ns = sys.stdin.read().strip()\nprint(\"true\" if is_valid(s) else \"false\")\n"
}$json$::jsonb
WHERE slug = 'valid-parentheses';

UPDATE coding_questions
SET starter_code = $json${
  "javascript": "const fs = require(\"fs\");\nconst data = fs.readFileSync(0, \"utf8\").trim().split(/\\s+/).filter(Boolean).map(Number);\nconst n = data.length ? data[0] : 0;\nconst nums = data.slice(1, n + 1);\n\nfunction maxSubarray(nums) {\n  // TODO: return the maximum sum of a non-empty contiguous subarray\n  return 0;\n}\n\nconsole.log(maxSubarray(nums));\n",
  "python": "import sys\n\ndef max_subarray(nums):\n    # TODO: return the maximum sum of a non-empty contiguous subarray\n    return 0\n\ndata = list(map(int, sys.stdin.read().split()))\nn = data[0] if data else 0\nnums = data[1:n + 1]\nprint(max_subarray(nums))\n"
}$json$::jsonb
WHERE slug = 'maximum-subarray';
