import { getStats } from '../lib/stats.ts';

export async function GET(req: Request): Promise<Response> {
  const stats = await getStats();
  const badge = new URL(req.url).searchParams.get('badge');

  if (badge === 'users' || badge === 'downloads') {
    const count = badge === 'users' ? stats.users : stats.downloads;
    return Response.json(
      {
        schemaVersion: 1,
        label: badge === 'users' ? 'students' : 'admit cards',
        message: count.toLocaleString('en-US'),
        color: badge === 'users' ? 'b4492a' : '2f7a45',
      },
      { headers: { 'cache-control': 'public, max-age=60, s-maxage=300' } },
    );
  }

  return Response.json(stats, {
    headers: { 'cache-control': 'public, max-age=30, s-maxage=60' },
  });
}
