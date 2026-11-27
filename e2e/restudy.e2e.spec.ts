import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';

test.describe('Restudy End-to-End Platform Journey', () => {
  test('full flow: login, host meet, peer MCQ join, kiosk QR, archive & kudos, staff admin CSV', async ({
    page,
  }) => {
    // 1. Sign in as Study Member Rivaldi
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: "Ready for today's study club?" })).toBeVisible();
    await page.getByLabel('Campus email').fill('rivaldi.yusuf@std.itb.ac.id');
    await page.getByLabel('Password', { exact: true }).fill('Password123!');
    await page.getByRole('button', { name: 'Sign in with Campus Account' }).click();

    await expect(page).toHaveURL(/\/$/);
    await expect(page.getByRole('heading', { name: /Course Clubs & Open Meets/i })).toBeVisible();

    // 2. Live Labtek V Floor Map (/rooms)
    await page.goto('/rooms');
    await expect(page.getByText('POD-01').first()).toBeVisible();

    // 3. Host Wizard (/host) -> Create new meet on POD-08
    await page.goto('/host');
    await expect(page.getByRole('heading', { name: /Host a Study Meet/i })).toBeVisible();

    await page.getByRole('button', { name: /POD-08/i }).click();
    await page.getByRole('button', { name: '14:00-15:30' }).click();
    await page.getByRole('button', { name: 'Next: Club & Syllabus' }).click();

    const customTitle = `E2E Graph Drill ${Date.now()}`;
    await page.locator('#wizard-title').fill(customTitle);

    await page.getByRole('button', { name: 'Next: Seats & Host MCQ' }).click();
    await page.locator('#host-mcq-question').fill('Which traversal visits vertices level by level from a root node?');
    await page.getByRole('textbox', { name: 'Option A' }).fill('Breadth-First Search');
    await page.getByRole('textbox', { name: 'Option B' }).fill('Depth-First Search');
    await page.getByRole('textbox', { name: 'Option C' }).fill('Topological Sort');
    await page.getByRole('textbox', { name: 'Option D' }).fill('Binary Lifting');
    await page.getByRole('button', { name: 'Book Pod & Launch Meet' }).click();

    await expect(page).toHaveURL(/\/meets\/[0-9a-f-]+$/);
    const createdMeetId = page.url().split('/').pop()!;
    await expect(page.getByRole('heading', { name: customTitle })).toBeVisible();
    await expect(page.getByText('Host Seat #1').first()).toBeVisible();

    // 4. Sign out and sign in as Nadia to join via 1-MCQ Entry Gate
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Sign Out' }).click();
    await expect(page).toHaveURL(/\/login$/);

    await page.getByLabel('Campus email').fill('nadia.putri@std.itb.ac.id');
    await page.getByLabel('Password', { exact: true }).fill('Password123!');
    await page.getByRole('button', { name: 'Sign in with Campus Account' }).click();
    await expect(page).toHaveURL(/\/$/);

    await page.goto(`/meets/${createdMeetId}`);
    await page.getByRole('button', { name: 'Claim Seat via 1 MCQ' }).click();

    const dialog = page.locator('dialog');
    await expect(dialog).toBeVisible();
    await dialog.locator('#join-mcq-question').fill('What is the worst-case search complexity of an unbalanced BST?');
    await dialog.getByRole('textbox', { name: 'Option A' }).fill('O(n)');
    await dialog.getByRole('textbox', { name: 'Option B' }).fill('O(1)');
    await dialog.getByRole('textbox', { name: 'Option C' }).fill('O(log n)');
    await dialog.getByRole('textbox', { name: 'Option D' }).fill('O(sqrt n)');
    await dialog.getByRole('button', { name: 'Submit MCQ & Lock Seat' }).click();
    await expect(page.getByText(/Seat confirmed/i)).toBeVisible();

    // Leave seat so meet remains tidy if needed
    // 5. Inspect Past Archive & Historical Completed Quiz (/my-meets)
    await page.goto('/my-meets');
    await page.getByRole('button', { name: /Past Archive/i }).click();
    await expect(page.getByText(/IF2110 Past Clinic: Graph Traversal/i)).toBeVisible();
    await page.getByRole('button', { name: /Review Quiz Explanations/i }).first().click();
    await expect(page.getByText(/BFS visits frontier vertices in FIFO arrival order/i)).toBeVisible();

    // 6. Inspect Kiosk Rotating QR display (/kiosk/pod/:id)
    await page.goto('/kiosk/pod/00000000-0000-4000-8100-000000000001?token=kiosk-token-pod-01');
    await expect(page.getByText(/RST1:/)).toBeVisible();

    // 7. Staff Admin Console (/admin) + PII-Free CSV Download
    await page.goto('/profile');
    await page.getByRole('button', { name: 'Sign Out' }).click();
    await expect(page).toHaveURL(/\/login$/);

    await page.getByLabel('Campus email').fill('staff.labtek@itb.ac.id');
    await page.getByLabel('Password', { exact: true }).fill('Password123!');
    await page.getByRole('button', { name: 'Sign in with Campus Account' }).click();
    await expect(page).toHaveURL(/\/$/);

    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: /Campus Venue & Pilot Admin Console/i })).toBeVisible();
    await expect(page.getByText(/30-Day Pilot Metrics/i)).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: /Export Anonymized CSV/i }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('restudy-pilot-telemetry.csv');
    const csvPath = await download.path();
    const csvContent = await readFile(csvPath!, 'utf8');
    expect(csvContent).toContain('meet_id,anonymized_host_hash,course_code,pod_code');
    expect(csvContent).not.toContain('@std.itb.ac.id');
    expect(csvContent).not.toContain('13523');
  });
});
