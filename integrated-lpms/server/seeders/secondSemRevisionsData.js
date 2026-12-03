'use strict';

/**
 * Historical 2nd-Semester terms and authentic Revision 1 -> 2 -> 3 -> 4 evolution
 * for BIT322L (Applications Development and Emerging Technologies) and
 * BIT324L (Software Engineering), aligned with the BSIT Program of Study
 * (Effectivity: 1st Semester SY 2022-2023, Program Revision No. 04).
 *
 * Lineage:
 *   Rev 1 — 2nd Semester SY 2022-2023 (Approved baseline)
 *   Rev 2 — 2nd Semester SY 2023-2024 (Approved, revised from Rev 1)
 *   Rev 3 — 2nd Semester SY 2024-2025 (Approved, revised from Rev 2)
 *   Rev 4 — 2nd Semester SY 2025-2026 (Approved, revised from Rev 3 — latest standardized data)
 *   Rev 4 — 2nd Semester SY 2026-2027 (Current term Draft, carries forward Rev 4 until modified & approved)
 */

const REVISION_TERMS = [
  {
    revisionNumber: 1,
    period: {
      label: '2nd Semester SY 2022-2023',
      school_year: '2022-2023',
      semester: '2nd Semester',
      is_active: false,
      sort_order: -2,
      status: 'Closed',
      closed_at: new Date('2023-05-01T07:59:59Z'),
      start_date: '2022-11-07',
      end_date: '2023-04-22',
      classes_start: '2022-11-14',
      prelim_exam: '2022-12-16',
      midterm_exam: '2023-01-27',
      semifinal_exam: '2023-03-03',
      final_exam: '2023-04-14',
    },
    dates: {
      assigned: new Date('2022-11-01T08:00:00Z'),
      submitted: new Date('2022-11-09T09:30:00Z'),
      libraryAccepted: new Date('2022-11-10T10:15:00Z'),
      programHeadAccepted: new Date('2022-11-11T14:00:00Z'),
      approved: new Date('2022-11-14T16:00:00Z'),
      consultantSuggest: new Date('2022-11-18T09:00:00Z'),
    },
  },
  {
    revisionNumber: 2,
    period: {
      label: '2nd Semester SY 2023-2024',
      school_year: '2023-2024',
      semester: '2nd Semester',
      is_active: false,
      sort_order: -1,
      status: 'Closed',
      closed_at: new Date('2024-05-01T07:59:59Z'),
      start_date: '2023-11-06',
      end_date: '2024-04-20',
      classes_start: '2023-11-13',
      prelim_exam: '2023-12-15',
      midterm_exam: '2024-01-26',
      semifinal_exam: '2024-03-01',
      final_exam: '2024-04-12',
    },
    dates: {
      assigned: new Date('2023-11-01T08:00:00Z'),
      submitted: new Date('2023-11-07T09:00:00Z'),
      returned: new Date('2023-11-08T13:30:00Z'),
      resubmitted: new Date('2023-11-10T10:00:00Z'),
      libraryAccepted: new Date('2023-11-11T10:30:00Z'),
      programHeadAccepted: new Date('2023-11-12T15:00:00Z'),
      approved: new Date('2023-11-14T16:00:00Z'),
      consultantSuggest: new Date('2023-11-20T10:00:00Z'),
    },
  },
  {
    revisionNumber: 3,
    period: {
      label: '2nd Semester SY 2024-2025',
      school_year: '2024-2025',
      semester: '2nd Semester',
      is_active: false,
      sort_order: 0,
      status: 'Closed',
      closed_at: new Date('2025-05-01T07:59:59Z'),
      start_date: '2024-11-04',
      end_date: '2025-04-26',
      classes_start: '2024-11-11',
      prelim_exam: '2024-12-13',
      midterm_exam: '2025-01-24',
      semifinal_exam: '2025-02-28',
      final_exam: '2025-04-11',
    },
    dates: {
      assigned: new Date('2024-10-29T08:00:00Z'),
      submitted: new Date('2024-11-05T09:00:00Z'),
      returned: new Date('2024-11-07T11:00:00Z'),
      resubmitted: new Date('2024-11-09T14:00:00Z'),
      libraryAccepted: new Date('2024-11-10T10:00:00Z'),
      programHeadAccepted: new Date('2024-11-11T15:00:00Z'),
      approved: new Date('2024-11-13T16:00:00Z'),
      consultantSuggest: new Date('2024-11-19T10:00:00Z'),
    },
  },
  {
    revisionNumber: 4,
    period: {
      label: '2nd Semester SY 2025-2026',
      school_year: '2025-2026',
      semester: '2nd Semester',
      is_active: false,
      sort_order: 1,
      status: 'Closed',
      closed_at: new Date('2026-05-01T07:59:59Z'),
      start_date: '2025-11-10',
      end_date: '2026-04-25',
      classes_start: '2025-11-17',
      prelim_exam: '2025-12-19',
      midterm_exam: '2026-01-30',
      semifinal_exam: '2026-03-06',
      final_exam: '2026-04-17',
    },
    dates: {
      assigned: new Date('2025-11-03T08:00:00Z'),
      submitted: new Date('2025-11-12T09:00:00Z'),
      libraryAccepted: new Date('2025-11-13T10:00:00Z'),
      programHeadAccepted: new Date('2025-11-14T14:00:00Z'),
      approved: new Date('2025-11-17T16:00:00Z'),
      consultantSuggest: new Date('2025-11-24T10:00:00Z'),
    },
  },
];

// ---------------------------------------------------------------------------
// Per-course revision overrides (Rev 1, 2, 3 evolve smoothly toward Rev 4)
// ---------------------------------------------------------------------------
const REVISION_OVERRIDES = {
  BIT322L: {
    1: {
      description: `This course introduces the development of modern web and cross-platform mobile applications alongside foundational emerging technologies in computing. It builds on prior programming and human-computer interaction courses to guide students in producing functional application prototypes.

Students build component-based front ends using React, create RESTful web back ends using Node.js and Express with relational and document databases, and develop cross-platform mobile interfaces with Flutter. The final unit introduces cloud computing models, introductory machine learning concepts, and Internet of Things architectures.

Through laboratory exercises and project deliverables, learners practice Git version control, foundational testing, and responsible computing practices aligned with the Data Privacy Act of 2012.`,
      courseOutcomes: [
        'CO1: Apply web application architecture concepts and React component fundamentals in building responsive user interfaces.',
        'CO2: Develop full-stack web applications using Node.js, Express, relational/NoSQL databases, and session/token authentication.',
        'CO3: Create cross-platform mobile applications with Flutter that persist local data and consume web APIs.',
        'CO4: Explore emerging technologies such as cloud computing, machine learning, and the Internet of Things in an application prototype.',
      ],
      curriculumPatches: {
        3: {
          topicIdx: 1,
          title: 'Front-End Bundling and Static Hosting',
          subtopics: [
            { title: 'Bundling React Applications with Create React App and Webpack', minutes: 50 },
            { title: 'Environment Variables and Application Configuration', minutes: 45 },
            { title: 'Deploying Static Front Ends to Cloud Hosting', minutes: 55 },
          ],
        },
        4: {
          topicIdx: 1,
          title: 'RESTful API Design Basics',
          subtopics: [
            { title: 'REST Principles and Resource Modeling', minutes: 55 },
            { title: 'API Versioning, Pagination, and Status Codes', minutes: 50 },
            { title: 'Testing and Documenting Endpoints with Postman Collections', minutes: 45 },
          ],
        },
        12: {
          topicIdx: 1,
          title: 'Introduction to Machine Learning for Applications',
          subtopics: [
            { title: 'Machine Learning Concepts: Supervised and Unsupervised Learning', minutes: 55 },
            { title: 'Integrating Hosted Machine Learning APIs into Web Apps', minutes: 50 },
            { title: 'Evaluating Model Accuracy and Latency in Application Workflows', minutes: 45 },
          ],
        },
      },
      weekRefPatches: {
        4: ['node-express', 'express-guide'],
        11: ['beginning-flutter', 'flutter-docs'],
        12: ['erl-cloud', 'nist-800-145'],
        14: ['geron-ml', 'data-privacy-act'],
        15: ['geron-ml', 'ethereum-intro'],
      },
      returnReview: null,
      consultantSuggestion: {
        weekIdx: 4,
        comment_for: 'topics',
        targetKind: 'subtopic',
        targetIdx: 5,
        message: 'For the next school year, transition front-end tooling from Create React App to Vite, introduce OpenAPI 3.x specifications for REST API documentation, and expand OWASP Top 10 and Docker containerization labs.',
      },
    },
    2: {
      description: `This course covers the development of modern full-stack web and cross-platform mobile applications and the integration of emerging computing technologies. It builds on prior programming and design courses to prepare students to deliver containerized, secure application solutions.

Students build responsive React front ends bundled with Vite, develop documented RESTful services using Node.js, Express, and OpenAPI with OWASP Top 10 mitigations and Docker deployment, and create Flutter mobile apps backed by web services. The course also introduces cloud computing, machine learning APIs, and Internet of Things concepts.

Through hands-on laboratory exercises and project work, learners apply version control, automated API testing, and ethical compliance with the Data Privacy Act of 2012.`,
      courseOutcomes: [
        'CO1: Apply web application architecture concepts, React hooks, and modern Vite bundling to build responsive user interfaces.',
        'CO2: Develop full-stack web applications by integrating documented RESTful back-end services, authentication, OWASP security controls, and Docker deployment.',
        'CO3: Create cross-platform mobile applications with Flutter that manage state, persist local data, and consume web services.',
        'CO4: Integrate emerging technologies such as cloud computing, machine learning, and the Internet of Things into a working prototype and discuss ethical implications.',
      ],
      curriculumPatches: {
        11: {
          topicIdx: 0,
          title: 'Mobile Testing and Build Packaging',
          subtopics: [
            { title: 'Unit and Widget Testing in Flutter', minutes: 50 },
            { title: 'Debugging Mobile Layouts and Profiling Performance', minutes: 50 },
            { title: 'Packaging Android APK and iOS Release Builds', minutes: 50 },
          ],
        },
        12: {
          topicIdx: 1,
          title: 'Machine Learning APIs for Applications',
          subtopics: [
            { title: 'Machine Learning Concepts: Supervised and Unsupervised Learning', minutes: 55 },
            { title: 'Using Pre-Trained Models and Machine Learning APIs', minutes: 50 },
            { title: 'Model Inference Trade-Offs: Cloud vs. Edge Execution', minutes: 45 },
          ],
        },
      },
      weekRefPatches: {
        11: ['beginning-flutter', 'flutter-docs'],
        12: ['erl-cloud', 'nist-800-145'],
        14: ['geron-ml', 'data-privacy-act', 'unesco-ai-ethics'],
        15: ['geron-ml', 'ethereum-intro'],
      },
      returnReview: {
        role: 'PROGRAM_HEAD',
        note: 'Please align Week 7 security labs with current OWASP Top 10 controls before endorsement.',
        comments: [
          {
            weekIdx: 6,
            comment_for: 'topics',
            targetKind: 'subtopic',
            targetIdx: 0,
            comment_type: 'revision',
            message: 'Explicitly include injection prevention, XSS mitigation, and CORS configuration under Web Application Security so CO2 security coverage is verifiable.',
          },
        ],
      },
      consultantSuggestion: {
        weekIdx: 11,
        comment_for: 'topics',
        targetKind: 'subtopic',
        targetIdx: 0,
        message: 'Recommend adding OWASP Mobile Top 10 security checks, Firebase real-time synchronization labs, and MQTT 5.0 / ARCore hands-on exploration in next year’s revision.',
      },
    },
    3: {
      description: `This course covers the development of modern web and mobile applications and the integration of emerging technologies shaping the computing industry. It builds on prior programming and design courses to prepare students to create complete, secure, cloud-connected application solutions.

Students build responsive React front ends with accessibility basics, develop authenticated Node.js and Express REST APIs containerized with Docker, and create cross-platform Flutter mobile applications connected to Firebase with OWASP Mobile Top 10 hardening. The final unit explores cloud computing, machine learning, MQTT-based Internet of Things, augmented reality with ARCore, and blockchain fundamentals.

Through laboratory exercises and project-based work, learners apply secure coding practices, testing, and compliance with the Data Privacy Act of 2012.`,
      courseOutcomes: [
        'CO1: Apply web application architecture concepts and a component-based front-end framework in building responsive, accessible user interfaces.',
        'CO2: Develop full-stack web applications by integrating RESTful back-end services, databases, authentication, and secure coding practices.',
        'CO3: Create cross-platform mobile applications that consume cloud services and apply mobile design, data persistence, and OWASP mobile release practices.',
        'CO4: Integrate emerging technologies such as cloud computing, machine learning, IoT, and extended reality into an application prototype and evaluate legal and privacy implications.',
      ],
      curriculumPatches: {
        12: {
          topicIdx: 1,
          title: 'Machine Learning for Applications',
          subtopics: [
            { title: 'Machine Learning Concepts: Supervised and Unsupervised Learning', minutes: 55 },
            { title: 'Using Pre-Trained Models and Machine Learning APIs', minutes: 50 },
            { title: 'Deploying TensorFlow Lite Models in Mobile Prototypes', minutes: 45 },
          ],
        },
      },
      weekRefPatches: {
        15: ['geron-ml', 'ethereum-intro'],
      },
      returnReview: {
        role: 'LIBRARY_DIRECTOR',
        note: 'Add current 2024 mobile security and ML open educational resources to support CO3 and CO4.',
        comments: [
          {
            weekIdx: 11,
            comment_for: 'references',
            targetKind: 'reference',
            targetIdx: 0,
            comment_type: 'revision',
            message: 'Include the 2024 OWASP Mobile Top 10 guide alongside the Flutter textbook so mobile release security references remain current.',
          },
        ],
      },
      consultantSuggestion: {
        weekIdx: 12,
        comment_for: 'topics',
        targetKind: 'subtopic',
        targetIdx: 5,
        message: 'For SY 2025-2026, update TensorFlow Lite coverage to Google LiteRT and add structured evaluation of responsible AI ethics (UNESCO Recommendation on the Ethics of AI) during prototype defense.',
      },
    },
    4: {
      // Latest standardized dataset from appDevEmergingTechData.js verbatim
      returnReview: null,
      consultantSuggestion: {
        weekIdx: 14,
        comment_for: 'topics',
        targetKind: 'subtopic',
        targetIdx: 1,
        message: 'Strong coverage of LiteRT, UNESCO AI Ethics, and Data Privacy Act compliance. Continue tracking newer textbook editions for React and Node.js in upcoming terms.',
      },
    },
  },

  BIT324L: {
    1: {
      description: `This course introduces the foundational principles, processes, and disciplined methods of software engineering for specifying, designing, implementing, testing, and maintaining reliable software systems.

Students study plan-driven and iterative process models, requirements elicitation and specification, structured UML modeling, object-oriented design, Git version control, systematic unit and black-box testing, and software project scheduling.

Working in student teams on a semester-long project, learners produce a Software Requirements Specification, a Software Design Document, a tested software application, and final project documentation grounded in professional ethics.`,
      courseOutcomes: [
        'CO1: Apply software process models, requirements engineering practices, and professional ethics in defining the scope and specifications of a software project.',
        'CO2: Design software architecture and detailed object-oriented models using UML diagrams and core design principles.',
        'CO3: Construct working software modules collaboratively using version control, clean coding practices, and structured code reviews.',
        'CO4: Evaluate software quality through systematic testing, defect tracking, and project management practices, and present the delivered software system.',
      ],
      curriculumPatches: {
        4: {
          topicIdx: 1,
          title: 'Architectural Design Fundamentals',
          subtopics: [
            { title: 'Architectural Design Decisions and Quality Trade-Offs', minutes: 55 },
            { title: 'Layered, Client-Server, and MVC Architectural Styles', minutes: 50 },
            { title: 'Documenting System Context and Component Views', minutes: 45 },
          ],
        },
        8: {
          topicIdx: 0,
          title: 'Iterative and Agile Team Practices',
          subtopics: [
            { title: 'Iterative Delivery and Cross-Functional Team Roles', minutes: 50 },
            { title: 'Planning Releases, Stand-Ups, and Sprint Reviews', minutes: 55 },
            { title: 'Managing Product Backlogs and User Stories', minutes: 45 },
          ],
        },
        10: {
          topicIdx: 0,
          title: 'Build Automation and Integration Practices',
          subtopics: [
            { title: 'Build Automation and Dependency Management', minutes: 50 },
            { title: 'Automated Integration Builds and Smoke Testing', minutes: 55 },
            { title: 'Release Packaging and Staging Environments', minutes: 45 },
          ],
        },
      },
      weekRefPatches: {
        4: ['pressman', 'omg-uml'],
        7: ['pressman', 'fowler-uml'],
        10: ['clean-code', 'pro-git'],
        14: ['sommerville', 'owasp-top10'],
      },
      returnReview: null,
      consultantSuggestion: {
        weekIdx: 4,
        comment_for: 'topics',
        targetKind: 'subtopic',
        targetIdx: 5,
        message: 'Introduce the C4 Model for visualizing software architecture and formalize Scrum roles, events, and GitHub Flow pull-request workflows in next year’s revision.',
      },
    },
    2: {
      description: `This course introduces the principles, methods, and professional practices of software engineering for specifying, designing, constructing, testing, and maintaining dependable software systems.

Students examine software process models, ISO/IEC/IEEE 29148 requirements engineering, architectural modeling with the C4 Model and UML, SOLID principles and design patterns, Scrum agile development with GitHub Flow, and structured software testing and project management.

Working in teams on a semester-long client project, learners produce a Software Requirements Specification, an IEEE 1016 Software Design Document, iterative sprint increments, and a tested product guided by the ACM/IEEE-CS Software Engineering Code of Ethics.`,
      courseOutcomes: [
        'CO1: Apply software process models, ISO/IEC/IEEE 29148 requirements engineering practices, and professional ethics in specifying a software project.',
        'CO2: Design the software architecture and detailed system models of a software project using C4 diagrams, UML, SOLID principles, and design patterns.',
        'CO3: Construct working software increments using Scrum, GitHub Flow version control, clean code, and refactoring in a collaborative team.',
        'CO4: Evaluate software quality through systematic black-box/white-box testing, quality assurance, and project management, and defend the delivered product.',
      ],
      curriculumPatches: {
        10: {
          topicIdx: 0,
          title: 'Automated Builds and Continuous Integration Basics',
          subtopics: [
            { title: 'Build Automation and Dependency Management', minutes: 50 },
            { title: 'Setting Up Continuous Integration Checks on Pull Requests', minutes: 55 },
            { title: 'Release Branching and Deployment Readiness', minutes: 45 },
          ],
        },
        11: {
          topicIdx: 0,
          title: 'Software Reuse and Configuration Management',
          subtopics: [
            { title: 'Component-Based Reuse, Libraries, and Frameworks', minutes: 50 },
            { title: 'Open-Source Software Licensing Considerations', minutes: 50 },
            { title: 'Configuration Management and Release Tagging', minutes: 50 },
          ],
        },
      },
      weekRefPatches: {
        10: ['clean-code', 'pro-git'],
        14: ['sommerville', 'owasp-top10'],
      },
      returnReview: {
        role: 'PROGRAM_HEAD',
        note: 'Clarify IEEE 1016 design rationale and trade-off analysis in Week 8 SDD coverage.',
        comments: [
          {
            weekIdx: 7,
            comment_for: 'topics',
            targetKind: 'subtopic',
            targetIdx: 4,
            comment_type: 'revision',
            message: 'Include explicit architecture trade-off analysis and peer walkthroughs under Software Design Documentation to match CO2’s SDD presentation rubric.',
          },
        ],
      },
      consultantSuggestion: {
        weekIdx: 10,
        comment_for: 'topics',
        targetKind: 'subtopic',
        targetIdx: 1,
        message: 'For next school year, integrate hands-on GitHub Actions CI pipelines, Twelve-Factor App configuration principles, and ISO/IEC/IEEE 29119 testing standards.',
      },
    },
    3: {
      description: `This course introduces the principles, methods, and professional practices of software engineering for specifying, designing, building, testing, and maintaining reliable and secure software systems.

Students examine software process models, ISO/IEC/IEEE 29148 requirements engineering, architectural and object-oriented design with C4 diagrams and UML, Scrum with GitHub Flow, clean code, GitHub Actions continuous integration, Twelve-Factor App practices, and ISO/IEC/IEEE 29119 software testing.

Working in teams on a semester-long client project, learners deliver an SRS, SDD, CI-verified sprint increments, and a quality-assured software product aligned with the ACM/IEEE-CS Software Engineering Code of Ethics.`,
      courseOutcomes: [
        'CO1: Apply software process models, requirements engineering practices, and professional ethics in defining the scope and specifications of a software project.',
        'CO2: Design the software architecture and detailed system models of a software project using UML, object-oriented design principles, and design patterns.',
        'CO3: Construct working software increments using Scrum, version control, clean code practices, and GitHub Actions continuous integration in a collaborative team.',
        'CO4: Evaluate software quality through ISO/IEC/IEEE 29119 testing, quality assurance, and project management techniques, and defend the delivered software product.',
      ],
      curriculumPatches: {
        14: {
          topicIdx: 0,
          title: 'Software Quality Assurance',
          subtopics: [
            { title: 'Software Quality Models and Non-Functional Quality Attributes', minutes: 50 },
            { title: 'Software Reviews, Inspections, and Audits', minutes: 50 },
            { title: 'Software Metrics: Size, Complexity, and Defect Density', minutes: 50 },
          ],
        },
      },
      weekRefPatches: {
        1: ['sommerville', 'se-code-ethics'],
        4: ['pressman', 'c4-model'],
      },
      returnReview: {
        role: 'LIBRARY_DIRECTOR',
        note: 'Update quality and body-of-knowledge OERs to SWEBOK v4.0 and ISO/IEC 25010:2023.',
        comments: [
          {
            weekIdx: 14,
            comment_for: 'references',
            targetKind: 'reference',
            targetIdx: 0,
            comment_type: 'revision',
            message: 'Adopt ISO/IEC 25010:2023 (SQuaRE Product Quality Model) and SWEBOK Guide v4.0 (2024) so Week 2, Week 5, and Week 15 reference the latest international standards.',
          },
        ],
      },
      consultantSuggestion: {
        weekIdx: 3,
        comment_for: 'topics',
        targetKind: 'subtopic',
        targetIdx: 5,
        message: 'For SY 2025-2026, embed Data Privacy Act of 2012 compliance into requirements specification (Week 4) and align Week 15 QA audits with ISO/IEC 25010:2023 and OWASP Top 10.',
      },
    },
    4: {
      // Latest standardized dataset from softwareEngineeringData.js verbatim
      returnReview: null,
      consultantSuggestion: {
        weekIdx: 14,
        comment_for: 'topics',
        targetKind: 'subtopic',
        targetIdx: 0,
        message: 'Comprehensive alignment with SWEBOK v4.0, ISO/IEC 25010:2023, ISO/IEC/IEEE 29119, OWASP Top 10, and Data Privacy Act of 2012. Recommend reviewing newer agile/testing editions next cycle.',
      },
    },
  },
};

function deepClone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function buildRevisionVariant(baseData, revNum) {
  const code = baseData.meta.course_no;
  const spec = (REVISION_OVERRIDES[code] && REVISION_OVERRIDES[code][revNum]) || {};
  const variant = {
    meta: deepClone(baseData.meta),
    description: spec.description || baseData.description,
    courseOutcomes: spec.courseOutcomes ? deepClone(spec.courseOutcomes) : deepClone(baseData.courseOutcomes),
    poAlignments: deepClone(baseData.poAlignments),
    iloTemplates: deepClone(baseData.iloTemplates),
    references: deepClone(baseData.references),
    weeklyReferencePairs: deepClone(baseData.weeklyReferencePairs),
    weeklyCurriculum: deepClone(baseData.weeklyCurriculum),
    weeklyTlasAndAssessments: deepClone(baseData.weeklyTlasAndAssessments),
    returnReview: spec.returnReview ? deepClone(spec.returnReview) : null,
    consultantSuggestion: spec.consultantSuggestion ? deepClone(spec.consultantSuggestion) : null,
  };

  if (spec.curriculumPatches) {
    for (const [wIdxStr, patch] of Object.entries(spec.curriculumPatches)) {
      const wIdx = Number(wIdxStr);
      const week = variant.weeklyCurriculum.find((w) => w.weekIdx === wIdx);
      if (week && week.topics[patch.topicIdx]) {
        week.topics[patch.topicIdx] = {
          ...week.topics[patch.topicIdx],
          title: patch.title,
          subtopics: deepClone(patch.subtopics),
        };
      }
    }
  }

  if (spec.weekRefPatches) {
    for (const [wIdxStr, refs] of Object.entries(spec.weekRefPatches)) {
      variant.weeklyReferencePairs[Number(wIdxStr)] = deepClone(refs);
    }
  }

  // the Bloom level in front of each CO and ILO, as on the university's COAEP (bloomTags.js)
  return require('./bloomTags').withBloomTags(variant);
}

module.exports = {
  REVISION_TERMS,
  REVISION_OVERRIDES,
  buildRevisionVariant,
};
