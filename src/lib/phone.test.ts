// Rodar: node --test --experimental-strip-types src/lib/phone.test.ts
import assert from "node:assert/strict";
import { test } from "node:test";
import { maskPhone, phoneDigits, phoneValid } from "./phone.ts";

/** O campo reformata a cada tecla, como no onChange. */
const type = (text: string) => [...text].reduce((field, key) => maskPhone(field + key), "");

test("+55, 0 inicial e DDD 55 chegam completos, colados ou digitados", () => {
  for (const [input, digits] of [
    ["+55 82 98888-7777", "82988887777"],
    ["+55 (82) 3333-4444", "8233334444"],
    ["082 98888-7777", "82988887777"],
    ["(55) 98888-7777", "55988887777"],
    ["55 3333-4444", "5533334444"],
    ["+55 55 98888-7777", "55988887777"],
  ]) {
    for (const field of [maskPhone(input), type(input)]) {
      assert.equal(phoneDigits(field), digits, input);
      assert.ok(phoneValid(field), input);
    }
  }
  assert.equal(maskPhone("8233334444"), "(82) 3333-4444");
});

test("número incompleto ou comprido demais não passa nem é cortado", () => {
  for (const input of ["", "82 98888", "(82) 9888-777", "82 98888-77770"]) assert.equal(phoneValid(maskPhone(input)), false, input);
  assert.equal(phoneDigits(maskPhone("82 98888-77770")), "829888877770");
});
