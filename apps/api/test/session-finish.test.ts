import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eq } from 'drizzle-orm';
import { db } from '../src/db/index.js';
import { studies, surveyQuestions } from '../src/db/schema.js';
import { fixture, post } from './fixtures.js';

for (const enableSus of [false, true]) {
  for (const custom of [false, true]) {
    test(`completion with SUS=${enableSus} and custom=${custom}`, async t => {
      const f = await fixture(t, 1, { enableSus, maxRespondents: 1 });
      const question = custom ? (await db.insert(surveyQuestions).values({
        studyId: f.study.id, prompt: 'Feedback?', questionType: 'open_text', orderIndex: 1,
      }).returning())[0] : undefined;
      const { sessionToken } = await (await f.start()).json();
      assert.equal((await f.finish(sessionToken)).status, 200);
      if (enableSus || custom) {
        assert.equal((await f.state(sessionToken)).status, 'in_progress');
        const submit = () => post(`/api/public/sessions/${sessionToken}/survey`, {
          susAnswers: enableSus ? Array(10).fill(4) : null,
          customAnswers: question ? [{ questionId: question.id, answerValue: 'Done' }] : [],
        });
        assert.equal((await submit()).status, 200);
        const completedAt = (await f.state(sessionToken)).completedAt;
        assert.equal((await submit()).status, 200);
        assert.deepEqual((await f.state(sessionToken)).completedAt, completedAt);
      }
      assert.equal((await f.state(sessionToken)).status, 'completed');
      assert.equal((await db.select().from(studies).where(eq(studies.id, f.study.id)))[0].status, 'closed');
    });
  }
}
