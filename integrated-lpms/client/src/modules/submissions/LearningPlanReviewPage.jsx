import React, { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../shared/AuthContext.jsx';
import ApprovalSyllabus from './pages/ApprovalSyllabus.jsx';
import Skeleton from './layouts/Skeleton.jsx';
import ApprovalSyllabusSections from './components/ApprovalSyllabusSections.jsx';
import { fetchJson } from './utils/api.js';
import pageStyles from './styles/ApprovalSyllabus.module.sass';
import reviewStyles from './styles/ApprovalSyllabusSections.module.sass';
import previewStyles from './styles/SyllabusPreview.module.sass';
import { Bone, Loading } from './components/LoadingSkeleton.jsx';
import { SectionShape } from './components/SectionSkeleton.jsx';
import { ApprovalChainSkeleton } from './components/ApprovalChainStatus.jsx';
import CommentsSidebar from './components/CommentsSidebar.jsx';

// The review page's own frame while the offering is looked up: the back button and course title, the action
// buttons, the section tabs, the approval chain, the plan and the comments panel, where the real ones will be.
const ReviewPageSkeleton = () => (
  <Loading label="Loading learning plan review…">
    <div className={reviewStyles.container} aria-hidden="true">
      <nav className={reviewStyles.nav04}>
        <div className={reviewStyles.nav04Top}>
          <div className={reviewStyles.nav04Crumb}>
            <span className={reviewStyles.btnBackSquare} />
            <div className={reviewStyles.crumbText}><Bone w={72} h={14} /><Bone w={220} h={14} /><Bone w={96} h={22} style={{ borderRadius: 999 }} /></div>
          </div>
          <div className={reviewStyles.nav04Actions}><Bone w={132} h={34} /><Bone w={104} h={34} /><Bone w={34} h={34} /></div>
        </div>
        <div className={reviewStyles.nav04Bottom}>
          {[120, 230, 130, 96, 150].map((w, i) => <Bone key={i} w={w} h={14} style={{ margin: '12px 10px' }} />)}
        </div>
      </nav>
      <div className={reviewStyles['chain-strip']}><ApprovalChainSkeleton /></div>
      <div className={reviewStyles['review-workspace']}>
        <div className={reviewStyles['plan-pane']}>
          <div className={`${reviewStyles['dynamic-sections']} ${previewStyles.syllabusSkin}`}>
            <SectionShape section="Course Details" />
          </div>
        </div>
        <CommentsSidebar loading collapsed={typeof window !== 'undefined' && window.innerWidth <= 1024} onToggle={() => {}} />
      </div>
    </div>
  </Loading>
);

function roleToKey(role) {
  const s = String(role || '').toLowerCase();
  if (s.includes('vpaa')) return 'vpaa';
  if (s.includes('dean')) return 'dean';
  if (s.includes('program')) return 'program-head';
  if (s.includes('librar')) return 'director-of-libraries';
  if (s.includes('consultant')) return 'industry-consultant';
  if (s.includes('instructor')) return 'instructor';
  return 'program-head';
}

export default function LearningPlanReviewPage() {
  const params = useParams();
  const [searchParams] = useSearchParams();
  const { activeRole } = useAuth();

  // Opened on the native Submissions route (/role/:approver/courses/:code): ApprovalSyllabus renders it (below).
  // Every hook runs before that return, so switching between the two routes never changes the hook count.
  const nativeRoute = Boolean(params.approver && params.code);

  // Otherwise opened via unified /submissions/review/:pcId — resolve courseCode & revNum from workflow endpoint.
  const pcId = params.pcId || searchParams.get('pcId') || '';
  const queryCode = searchParams.get('code') || '';
  const queryRev = searchParams.get('revNum') || '';
  const [meta, setMeta] = useState({
    loading: !nativeRoute && Boolean(pcId && !queryCode),
    code: queryCode,
    revNum: queryRev,
  });

  useEffect(() => {
    if (nativeRoute || !pcId || queryCode) return undefined;
    let alive = true;
    fetchJson(`/api/assignments/offering/${encodeURIComponent(pcId)}`)
      .then((res) => {
        if (!alive) return;
        setMeta({
          loading: false,
          code: res?.plan?.code || res?.offering?.course?.course_no || res?.assignment?.course_code || '',
          revNum: String(res?.plan?.revision || res?.offering?.revision_number || queryRev || 1),
        });
      })
      .catch(() => {
        if (alive) setMeta((prev) => ({ ...prev, loading: false }));
      });
    return () => { alive = false; };
  }, [nativeRoute, pcId, queryCode, queryRev]);

  if (nativeRoute) {
    return <ApprovalSyllabus />;
  }

  const roleKey = roleToKey(activeRole);

  if (meta.loading) {
    return (
      <Skeleton bleed
        content={
          <div className={pageStyles.page}>
            <ReviewPageSkeleton />
          </div>
        }
      />
    );
  }

  return (
    <Skeleton bleed
      content={
        <div className={pageStyles.page}>
          <ApprovalSyllabusSections
            currentRole={roleKey}
            courseCode={meta.code}
            pcId={pcId}
            revNum={meta.revNum || queryRev}
          />
        </div>
      }
    />
  );
}
