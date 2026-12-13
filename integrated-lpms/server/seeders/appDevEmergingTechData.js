'use strict';

/**
 * BIT322L — Applications Development and Emerging Technologies: standardized Learning Plan dataset
 * (2nd Semester course). Same shape and standards as hciFoundationData.js:
 *   - 4 COs, 13 ILOs (1 orientation + 3 per CO), Prelim/Midterm/Semifinal/Final weights 20/30/50 per CO
 *   - 16 weeks (4 per CO, 5 contact hours each): Week 1 = 120 min orientation + 180 min regular,
 *     Weeks 2-16 = two topics x 150 min; every week cites at least one Textbook
 *   - 6 TLAs per week (pre-class, in-class, post-class) and 3 assessments per week
 *     (one graded ILO assessment in its CO's weeks, the rest formative)
 * References use string keys; the seeder resolves them to reference_ids. 'unc-handbook' and
 * 'ccs-vmo' are the institutional orientation references shared with the other courses.
 */

const meta = {
  course_no: 'BIT322L',
  course_title: 'Applications Development and Emerging Technologies',
  short: 'ADET',
  credit: '2 LEC, 1 LAB',
  contact_hrs: '2 Hrs Lec, 3 Hrs Lab',
  // Classification: the catalog's (seeders/data/program-of-study, BSIT "(4)Course Grouping").
  classification: 'Common Courses',
  year_lvl: 'THIRD YEAR',
  cmo: 'CMO No. 25 S. 2015',
  prerequisites_text: 'BIT313L, BIT314L',
  sections: ['BSIT 3A', 'BSIT 3B'],
  previousInstructorEmail: 'kristine.sanlorenzo@unc.edu.ph',
};

const description = `This course covers the development of modern web and mobile applications and the integration of emerging technologies that are shaping the computing industry. It builds on prior programming and design courses to prepare students to create complete, deployable application solutions.

Students will build responsive, component-based front ends with React, develop secure RESTful back-end services with Node.js and Express, and create cross-platform mobile applications with Flutter that connect to cloud services. The course then explores emerging technologies, including cloud computing, machine learning, the Internet of Things, extended reality, and blockchain, and how they can be integrated into practical applications.

Through laboratory exercises and project-based work, learners apply secure coding practices, version control, testing, and cloud deployment. The course also examines the ethical, social, and legal implications of emerging technologies, including responsible AI and compliance with the Data Privacy Act of 2012, so that graduates can deliver innovative applications that are useful, secure, and trustworthy.`;

const courseOutcomes = [
  'CO1: Apply web application architecture concepts and a component-based front-end framework in building responsive, accessible user interfaces.',
  'CO2: Develop full-stack web applications by integrating RESTful back-end services, databases, authentication, and secure coding practices.',
  'CO3: Create cross-platform mobile applications that consume cloud services and apply mobile design, data persistence, and release practices.',
  'CO4: Integrate emerging technologies such as machine learning, the Internet of Things, and extended reality into an application prototype and evaluate their ethical, social, and legal implications.',
];

// CO index (0..3) -> PO alignments [{ po_id, level }] (BSIT POs 1..10)
const poAlignments = [
  [{ po_id: 7, level: 'I' }, { po_id: 2, level: 'E' }, { po_id: 5, level: 'D' }],
  [{ po_id: 3, level: 'I' }, { po_id: 5, level: 'E' }, { po_id: 10, level: 'D' }],
  [{ po_id: 4, level: 'I' }, { po_id: 6, level: 'E' }, { po_id: 7, level: 'D' }],
  [{ po_id: 1, level: 'I' }, { po_id: 10, level: 'E' }, { po_id: 9, level: 'D' }],
];

const ORIENTATION_ILO = {
  coIdx: 0,
  description: "Cite the value and relevance of the University's and the College's VMO as related to the course",
  is_orientation: true,
  assessment_tool: null,
  prelim_weight: 0, midterm_weight: 0, semi_weight: 0, final_weight: 0,
  target: '60', ied_level: 'I', hours: 2, weeks: 0.4,
};

// 13 ILOs (index 0..12): coIdx 0 has 4 (1 orientation + 3 graded), coIdx 1..3 have 3 each
const iloTemplates = [
  ORIENTATION_ILO,
  // CO1 (Prelim)
  {
    coIdx: 0,
    description: 'Distinguish web application architectures, the client-server model and HTTP, and the component model of modern front-end frameworks.',
    is_orientation: false,
    assessment_tool: 'Objective Type Quiz',
    prelim_weight: 20, midterm_weight: 0, semi_weight: 0, final_weight: 0,
    target: '60', ied_level: 'I', hours: 6, weeks: 1.2,
  },
  {
    coIdx: 0,
    description: 'Determine how to build reusable, state-driven React components that consume data from a web API.',
    is_orientation: false,
    assessment_tool: 'Objective Type Activity (React)',
    prelim_weight: 30, midterm_weight: 0, semi_weight: 0, final_weight: 0,
    target: '60', ied_level: 'E', hours: 6, weeks: 1.2,
  },
  {
    coIdx: 0,
    description: 'Propose a responsive, component-based front end for a specified application problem that follows web standards and accessibility guidelines.',
    is_orientation: false,
    assessment_tool: 'Front-End Application Proposal',
    prelim_weight: 50, midterm_weight: 0, semi_weight: 0, final_weight: 0,
    target: '60', ied_level: 'D', hours: 6, weeks: 1.2,
  },
  // CO2 (Midterm)
  {
    coIdx: 1,
    description: 'Distinguish RESTful API design, server-side frameworks, data persistence options, and common web application security risks.',
    is_orientation: false,
    assessment_tool: 'Objective Type Quiz (Back-End Development)',
    prelim_weight: 0, midterm_weight: 20, semi_weight: 0, final_weight: 0,
    target: '60', ied_level: 'I', hours: 6, weeks: 1.2,
  },
  {
    coIdx: 1,
    description: 'Determine how to implement authenticated REST endpoints with input validation, error handling, and database integration.',
    is_orientation: false,
    assessment_tool: 'API Implementation Document',
    prelim_weight: 0, midterm_weight: 30, semi_weight: 0, final_weight: 0,
    target: '60', ied_level: 'E', hours: 7, weeks: 1.4,
  },
  {
    coIdx: 1,
    description: 'Propose a deployed full-stack web application that securely integrates the front end, the REST API, and the database.',
    is_orientation: false,
    assessment_tool: 'Full-Stack Application Presentation',
    prelim_weight: 0, midterm_weight: 50, semi_weight: 0, final_weight: 0,
    target: '60', ied_level: 'D', hours: 7, weeks: 1.4,
  },
  // CO3 (Semifinal)
  {
    coIdx: 2,
    description: '[UNDERSTANDING] Distinguish native, hybrid, and cross-platform mobile development approaches, the Flutter widget model, and mobile design guidelines.',
    is_orientation: false,
    assessment_tool: 'Objective Type Quiz (Mobile Development)',
    prelim_weight: 0, midterm_weight: 0, semi_weight: 20, final_weight: 0,
    target: '60', ied_level: 'I', hours: 6, weeks: 1.2,
  },
  {
    coIdx: 2,
    description: 'Determine how to implement navigation, state management, local storage, and cloud back-end services in a Flutter application.',
    is_orientation: false,
    assessment_tool: 'Mobile Application Implementation Document',
    prelim_weight: 0, midterm_weight: 0, semi_weight: 30, final_weight: 0,
    target: '60', ied_level: 'E', hours: 7, weeks: 1.4,
  },
  {
    coIdx: 2,
    description: 'Propose a cross-platform mobile application that synchronizes data with a cloud back end and is packaged for release.',
    is_orientation: false,
    assessment_tool: 'Mobile Application Demonstration',
    prelim_weight: 0, midterm_weight: 0, semi_weight: 50, final_weight: 0,
    target: '60', ied_level: 'D', hours: 7, weeks: 1.4,
  },
  // CO4 (Final)
  {
    coIdx: 3,
    description: '[UNDERSTANDING] Distinguish emerging technologies such as cloud computing, machine learning, the Internet of Things, extended reality, and blockchain, and their application domains.',
    is_orientation: false,
    assessment_tool: 'Objective Type Quiz (Emerging Technologies)',
    prelim_weight: 0, midterm_weight: 0, semi_weight: 0, final_weight: 20,
    target: '60', ied_level: 'I', hours: 6, weeks: 1.2,
  },
  {
    coIdx: 3,
    description: 'Determine how to integrate a pre-trained machine learning model or an IoT data source into an application and assess its ethical and legal implications.',
    is_orientation: false,
    assessment_tool: 'Emerging Technology Integration Report',
    prelim_weight: 0, midterm_weight: 0, semi_weight: 0, final_weight: 30,
    target: '60', ied_level: 'E', hours: 7, weeks: 1.4,
  },
  {
    coIdx: 3,
    description: 'Propose an application prototype that integrates an emerging technology and defend its feasibility, impact, and compliance with the Data Privacy Act of 2012.',
    is_orientation: false,
    assessment_tool: 'Emerging Technology Prototype Defense',
    prelim_weight: 0, midterm_weight: 0, semi_weight: 0, final_weight: 50,
    target: '60', ied_level: 'D', hours: 7, weeks: 1.4,
  },
];

// key -> reference. Textbooks first, then Online Resources, Open Educational Resources, library databases.
const references = [
  // TEXTBOOKS
  { key: 'learning-react', type: 'Textbook', title: 'Learning React: Modern Patterns for Developing React Apps (2nd Edition)', author: 'Alex Banks & Eve Porcello', isbn: '978-1-492-05172-5', link: null, publisher: "O'Reilly Media", publication_year: '2020-01-01', copies: 4 },
  { key: 'node-express', type: 'Textbook', title: 'Web Development with Node and Express: Leveraging the JavaScript Stack (2nd Edition)', author: 'Ethan Brown', isbn: '978-1-492-05351-4', link: null, publisher: "O'Reilly Media", publication_year: '2019-01-01', copies: 3 },
  { key: 'beginning-flutter', type: 'Textbook', title: 'Beginning Flutter: A Hands On Guide to App Development', author: 'Marco L. Napoli', isbn: '978-1-119-55082-2', link: null, publisher: 'Wrox (John Wiley & Sons)', publication_year: '2019-01-01', copies: 4 },
  { key: 'erl-cloud', type: 'Textbook', title: 'Cloud Computing: Concepts, Technology & Architecture', author: 'Thomas Erl, Zaigham Mahmood & Ricardo Puttini', isbn: '978-0-13-338752-0', link: null, publisher: 'Prentice Hall', publication_year: '2013-01-01', copies: 3 },
  { key: 'geron-ml', type: 'Textbook', title: 'Hands-On Machine Learning with Scikit-Learn, Keras, and TensorFlow (3rd Edition)', author: 'Aurélien Géron', isbn: '978-1-098-12597-4', link: null, publisher: "O'Reilly Media", publication_year: '2022-01-01', copies: 3 },

  // ONLINE RESOURCES
  { key: 'mdn', type: 'Online Resources', title: 'MDN Web Docs: Learn Web Development', author: 'Mozilla Developer Network Contributors', isbn: null, link: 'https://developer.mozilla.org/en-US/docs/Learn', publisher: 'Mozilla', publication_year: null, copies: null },
  { key: 'react-docs', type: 'Online Resources', title: 'React Documentation: Learn React', author: 'Meta Open Source', isbn: null, link: 'https://react.dev/learn', publisher: 'Meta Platforms', publication_year: null, copies: null },
  { key: 'express-guide', type: 'Online Resources', title: 'Express.js Guide: Routing, Middleware, and Error Handling', author: 'OpenJS Foundation', isbn: null, link: 'https://expressjs.com/en/guide/routing.html', publisher: 'OpenJS Foundation', publication_year: null, copies: null },
  { key: 'flutter-docs', type: 'Online Resources', title: 'Flutter Documentation: Build Apps for Any Screen', author: 'Google Flutter Team', isbn: null, link: 'https://docs.flutter.dev/', publisher: 'Google', publication_year: null, copies: null },
  { key: 'firebase-docs', type: 'Online Resources', title: 'Firebase Documentation: Authentication and Cloud Firestore', author: 'Google Firebase Team', isbn: null, link: 'https://firebase.google.com/docs', publisher: 'Google', publication_year: null, copies: null },
  { key: 'owasp-top10', type: 'Online Resources', title: 'OWASP Top 10: The Ten Most Critical Web Application Security Risks', author: 'OWASP Foundation', isbn: null, link: 'https://owasp.org/www-project-top-ten/', publisher: 'OWASP Foundation', publication_year: '2021-01-01', copies: null },
  { key: 'owasp-mobile', type: 'Online Resources', title: 'OWASP Mobile Top 10: Mobile Application Security Risks', author: 'OWASP Foundation', isbn: null, link: 'https://owasp.org/www-project-mobile-top-10/', publisher: 'OWASP Foundation', publication_year: '2024-01-01', copies: null },
  { key: 'docker-start', type: 'Online Resources', title: 'Docker Get Started Guide: Containerizing Applications', author: 'Docker Documentation Team', isbn: null, link: 'https://docs.docker.com/get-started/', publisher: 'Docker Inc.', publication_year: null, copies: null },
  { key: 'data-privacy-act', type: 'Online Resources', title: 'Data Privacy Act of 2012 (Republic Act No. 10173) and its Implementing Rules and Regulations', author: 'National Privacy Commission', isbn: null, link: 'https://privacy.gov.ph/data-privacy-act/', publisher: 'National Privacy Commission, Philippines', publication_year: '2012-01-01', copies: null },

  // OPEN EDUCATIONAL RESOURCES
  { key: 'webdev-design', type: 'Open Educational Resources', title: 'Learn Responsive Design', author: 'Google Chrome Developer Relations', isbn: null, link: 'https://web.dev/learn/design', publisher: 'web.dev (Google)', publication_year: '2022-01-01', copies: null },
  { key: 'openapi-spec', type: 'Open Educational Resources', title: 'OpenAPI Specification Version 3.1.0', author: 'OpenAPI Initiative', isbn: null, link: 'https://spec.openapis.org/oas/v3.1.0', publisher: 'The Linux Foundation', publication_year: '2021-01-01', copies: null },
  { key: 'nist-800-145', type: 'Open Educational Resources', title: 'NIST Special Publication 800-145: The NIST Definition of Cloud Computing', author: 'Peter Mell & Timothy Grance', isbn: null, link: 'https://csrc.nist.gov/pubs/sp/800/145/final', publisher: 'National Institute of Standards and Technology', publication_year: '2011-01-01', copies: null },
  { key: 'ml-crash-course', type: 'Open Educational Resources', title: 'Machine Learning Crash Course', author: 'Google for Developers', isbn: null, link: 'https://developers.google.com/machine-learning/crash-course', publisher: 'Google', publication_year: '2024-01-01', copies: null },
  { key: 'litert', type: 'Open Educational Resources', title: 'LiteRT (TensorFlow Lite): On-Device Machine Learning Guide', author: 'Google AI Edge Team', isbn: null, link: 'https://ai.google.dev/edge/litert', publisher: 'Google', publication_year: '2024-01-01', copies: null },
  { key: 'azure-iot', type: 'Open Educational Resources', title: 'What is Azure Internet of Things (IoT)?', author: 'Microsoft Learn', isbn: null, link: 'https://learn.microsoft.com/en-us/azure/iot/iot-introduction', publisher: 'Microsoft', publication_year: null, copies: null },
  { key: 'mqtt-5', type: 'Open Educational Resources', title: 'MQTT Version 5.0 OASIS Standard', author: 'OASIS MQTT Technical Committee', isbn: null, link: 'https://docs.oasis-open.org/mqtt/mqtt/v5.0/mqtt-v5.0.html', publisher: 'OASIS', publication_year: '2019-01-01', copies: null },
  { key: 'arcore', type: 'Open Educational Resources', title: 'ARCore Developer Guide: Building Augmented Reality Experiences', author: 'Google AR Team', isbn: null, link: 'https://developers.google.com/ar', publisher: 'Google', publication_year: null, copies: null },
  { key: 'ethereum-intro', type: 'Open Educational Resources', title: 'Introduction to Ethereum and Smart Contracts', author: 'Ethereum Foundation', isbn: null, link: 'https://ethereum.org/en/developers/docs/intro-to-ethereum/', publisher: 'Ethereum Foundation', publication_year: null, copies: null },
  { key: 'unesco-ai-ethics', type: 'Open Educational Resources', title: 'Recommendation on the Ethics of Artificial Intelligence', author: 'UNESCO', isbn: null, link: 'https://www.unesco.org/en/artificial-intelligence/recommendation-ethics', publisher: 'UNESCO', publication_year: '2021-01-01', copies: null },

  // LIBRARY DATABASES (curated institutional databases, filed as Online Resources)
  { key: 'ieee-iot-journal', type: 'Online Resources', category: 'Subscribed E-Journals', title: 'IEEE Xplore — IEEE Internet of Things Journal', author: 'IEEE Internet of Things Initiative', isbn: null, link: 'https://ieeexplore.ieee.org/xpl/RecentIssue.jsp?punumber=6488907', publisher: 'IEEE', publication_year: '2025-01-01', copies: null },
  { key: 'acm-tweb', type: 'Online Resources', category: 'Subscribed E-Journals', title: 'ACM Digital Library — ACM Transactions on the Web (TWEB)', author: 'Association for Computing Machinery', isbn: null, link: 'https://dl.acm.org/journal/tweb', publisher: 'ACM', publication_year: '2025-01-01', copies: null },
];

// Every week slice (including both Course Orientation and regular Week 1) cites at least 1 Textbook.
const weeklyReferencePairs = [
  [
    { ref: 'learning-react', is_orientation: true },
    { ref: 'unc-handbook', is_orientation: true },
    { ref: 'node-express', is_orientation: false },
    { ref: 'ccs-vmo', is_orientation: false },
    { ref: 'data-privacy-act', is_orientation: false },
  ],
  ['learning-react', 'mdn'],                          // Week 2: web architecture and modern JavaScript
  ['learning-react', 'react-docs'],                   // Week 3: React fundamentals
  ['learning-react', 'webdev-design', 'mdn'],         // Week 4: routing, responsive design, deployment
  ['node-express', 'express-guide', 'openapi-spec'],  // Week 5: Node.js, Express, REST design
  ['node-express', 'express-guide'],                  // Week 6: data persistence and authentication
  ['node-express', 'owasp-top10', 'react-docs'],      // Week 7: security and front/back integration
  ['node-express', 'docker-start'],                   // Week 8: testing and deployment
  ['beginning-flutter', 'flutter-docs'],              // Week 9: mobile approaches and Flutter
  ['beginning-flutter', 'flutter-docs'],              // Week 10: navigation, state, local storage
  ['beginning-flutter', 'firebase-docs'],             // Week 11: BaaS and web services
  ['beginning-flutter', 'owasp-mobile'],              // Week 12: mobile testing and release
  ['erl-cloud', 'nist-800-145', 'ml-crash-course'],   // Week 13: cloud computing and ML
  ['erl-cloud', 'azure-iot', 'mqtt-5', 'arcore'],     // Week 14: IoT, XR, and blockchain
  ['geron-ml', 'data-privacy-act', 'unesco-ai-ethics'], // Week 15: ethics and integration
  ['geron-ml', 'litert', 'ethereum-intro'],           // Week 16: prototype and defense
];

const weeklyCurriculum = [
  {
    weekIdx: 0,
    topics: [
      {
        title: 'Course Orientation and VMO Alignment',
        is_orientation: true,
        subtopics: [
          { title: 'University and College VMO, Core Values, and Quality Policy', minutes: 40 },
          { title: 'Course Outline, Course Description, and Classroom Policies', minutes: 45 },
          { title: 'AI Usage Policy and Course Requirements', minutes: 35 },
        ],
      },
      {
        title: 'Introduction to Applications Development',
        subtopics: [
          { title: 'Application Types: Web, Mobile, Desktop, and Embedded', minutes: 30 },
          { title: 'The Application Development Life Cycle and Team Roles', minutes: 30 },
          { title: 'Professional Ethics and the Data Privacy Act of 2012 in Application Development', minutes: 30 },
        ],
      },
      {
        title: 'Development Environment Setup',
        subtopics: [
          { title: 'Code Editors, Node.js, and Package Managers', minutes: 30 },
          { title: 'Version Control with Git and GitHub', minutes: 30 },
          { title: 'Browser Developer Tools and Debugging Basics', minutes: 30 },
        ],
      },
    ],
  },
  {
    weekIdx: 1,
    topics: [
      {
        title: 'Web Application Architecture',
        subtopics: [
          { title: 'The Client-Server Model and the HTTP Request-Response Cycle', minutes: 55 },
          { title: 'HTTP Methods, Status Codes, Headers, and Cookies', minutes: 50 },
          { title: 'Single-Page and Multi-Page Applications', minutes: 45 },
        ],
      },
      {
        title: 'Modern JavaScript for Application Development',
        subtopics: [
          { title: 'ES6+ Syntax: Modules, Arrow Functions, and Destructuring', minutes: 50 },
          { title: 'Asynchronous JavaScript: Promises and async/await', minutes: 55 },
          { title: 'The Fetch API and JSON Data Handling', minutes: 45 },
        ],
      },
    ],
  },
  {
    weekIdx: 2,
    topics: [
      {
        title: 'React Fundamentals',
        subtopics: [
          { title: 'Components, JSX, and Props', minutes: 55 },
          { title: 'State and Event Handling with Hooks', minutes: 50 },
          { title: 'Rendering Lists and Conditional Rendering', minutes: 45 },
        ],
      },
      {
        title: 'Component Design and Data Fetching',
        subtopics: [
          { title: 'Lifting State Up and Component Composition', minutes: 50 },
          { title: 'Side Effects with useEffect and Fetching API Data', minutes: 55 },
          { title: 'Forms and Controlled Components', minutes: 45 },
        ],
      },
    ],
  },
  {
    weekIdx: 3,
    topics: [
      {
        title: 'Routing and Responsive Front-End Design',
        subtopics: [
          { title: 'Client-Side Routing with React Router', minutes: 50 },
          { title: 'Responsive Layouts with CSS Flexbox and Grid', minutes: 55 },
          { title: 'Accessible Components and WCAG Basics for Web Applications', minutes: 45 },
        ],
      },
      {
        title: 'Front-End Build and Deployment',
        subtopics: [
          { title: 'Build Tools and Bundling with Vite', minutes: 50 },
          { title: 'Environment Variables and Application Configuration', minutes: 45 },
          { title: 'Deploying Static Front Ends to Cloud Hosting', minutes: 55 },
        ],
      },
    ],
  },
  {
    weekIdx: 4,
    topics: [
      {
        title: 'Server-Side Development with Node.js and Express',
        subtopics: [
          { title: 'The Node.js Runtime and the Event Loop', minutes: 50 },
          { title: 'Express Routing and Middleware', minutes: 55 },
          { title: 'Request Validation and Error Handling', minutes: 45 },
        ],
      },
      {
        title: 'RESTful API Design',
        subtopics: [
          { title: 'REST Principles and Resource Modeling', minutes: 55 },
          { title: 'API Versioning, Pagination, and Status Codes', minutes: 50 },
          { title: 'Documenting APIs with the OpenAPI Specification', minutes: 45 },
        ],
      },
    ],
  },
  {
    weekIdx: 5,
    topics: [
      {
        title: 'Data Persistence in Web Applications',
        subtopics: [
          { title: 'Relational Databases and SQL in Web Applications', minutes: 50 },
          { title: 'Using an ORM for Models and Migrations', minutes: 55 },
          { title: 'NoSQL Document Databases and When to Use Them', minutes: 45 },
        ],
      },
      {
        title: 'Authentication and Authorization',
        subtopics: [
          { title: 'Password Hashing and Session Management', minutes: 50 },
          { title: 'Token-Based Authentication with JSON Web Tokens', minutes: 55 },
          { title: 'Role-Based Access Control', minutes: 45 },
        ],
      },
    ],
  },
  {
    weekIdx: 6,
    topics: [
      {
        title: 'Web Application Security',
        subtopics: [
          { title: 'The OWASP Top 10 Web Application Security Risks', minutes: 55 },
          { title: 'Preventing Injection and Cross-Site Scripting', minutes: 50 },
          { title: 'HTTPS, CORS, and Secure Configuration', minutes: 45 },
        ],
      },
      {
        title: 'Integrating the Front End and Back End',
        subtopics: [
          { title: 'Consuming REST APIs from React', minutes: 50 },
          { title: 'Handling Loading, Error, and Empty States', minutes: 50 },
          { title: 'Full-Stack Project Structure and Environment Management', minutes: 50 },
        ],
      },
    ],
  },
  {
    weekIdx: 7,
    topics: [
      {
        title: 'Testing and Deploying Full-Stack Applications',
        subtopics: [
          { title: 'Automated API Testing', minutes: 50 },
          { title: 'Containerizing Applications with Docker', minutes: 55 },
          { title: 'Deploying Full-Stack Applications to a Cloud Platform', minutes: 45 },
        ],
      },
      {
        title: 'Full-Stack Project Integration',
        subtopics: [
          { title: 'Feature Completion and Code Review', minutes: 50 },
          { title: 'Web Performance Optimization Basics', minutes: 50 },
          { title: 'Preparing a Technical Demonstration', minutes: 50 },
        ],
      },
    ],
  },
  {
    weekIdx: 8,
    topics: [
      {
        title: 'Mobile Application Development Approaches',
        subtopics: [
          { title: 'Native, Hybrid, and Cross-Platform Development', minutes: 50 },
          { title: 'Mobile Platform Architectures: Android and iOS', minutes: 50 },
          { title: 'Mobile UI Guidelines: Material Design and Human Interface Guidelines', minutes: 50 },
        ],
      },
      {
        title: 'Flutter and Dart Fundamentals',
        subtopics: [
          { title: 'Dart Language Essentials', minutes: 55 },
          { title: 'The Flutter Widget Tree: Stateless and Stateful Widgets', minutes: 50 },
          { title: 'Layout Widgets and Responsive Mobile Screens', minutes: 45 },
        ],
      },
    ],
  },
  {
    weekIdx: 9,
    topics: [
      {
        title: 'Navigation and State Management in Flutter',
        subtopics: [
          { title: 'Navigation and Routing Between Screens', minutes: 50 },
          { title: 'State Management with Provider', minutes: 55 },
          { title: 'Forms, Input Validation, and User Feedback', minutes: 45 },
        ],
      },
      {
        title: 'Local Data Persistence on Mobile Devices',
        subtopics: [
          { title: 'Shared Preferences for Key-Value Storage', minutes: 45 },
          { title: 'SQLite Databases on Mobile Devices', minutes: 55 },
          { title: 'Offline-First Design Considerations', minutes: 50 },
        ],
      },
    ],
  },
  {
    weekIdx: 10,
    topics: [
      {
        title: 'Mobile Back-End as a Service',
        subtopics: [
          { title: 'Cloud Back Ends with Firebase', minutes: 50 },
          { title: 'Firebase Authentication and Cloud Firestore', minutes: 55 },
          { title: 'Push Notifications and Real-Time Updates', minutes: 45 },
        ],
      },
      {
        title: 'Consuming Web Services in Mobile Apps',
        subtopics: [
          { title: 'HTTP Requests and JSON Parsing in Dart', minutes: 50 },
          { title: 'Device Features: Camera, Location, and Permissions', minutes: 55 },
          { title: 'Mobile Security and Privacy Permissions', minutes: 45 },
        ],
      },
    ],
  },
  {
    weekIdx: 11,
    topics: [
      {
        title: 'Mobile Testing and Release',
        subtopics: [
          { title: 'Widget and Integration Testing in Flutter', minutes: 50 },
          { title: 'Performance Profiling and App Size Optimization', minutes: 50 },
          { title: 'Building and Signing Apps for Release', minutes: 50 },
        ],
      },
      {
        title: 'Mobile Application Demonstration Preparation',
        subtopics: [
          { title: 'App Store Guidelines and Listing Requirements', minutes: 45 },
          { title: 'User Acceptance Feedback and Iteration', minutes: 55 },
          { title: 'Demonstrating Mobile Features and Architecture', minutes: 50 },
        ],
      },
    ],
  },
  {
    weekIdx: 12,
    topics: [
      {
        title: 'Cloud Computing',
        subtopics: [
          { title: 'Cloud Service Models: IaaS, PaaS, and SaaS', minutes: 50 },
          { title: 'Cloud Deployment Models and the Shared Responsibility Model', minutes: 55 },
          { title: 'Serverless Computing and Cloud Functions', minutes: 45 },
        ],
      },
      {
        title: 'Machine Learning for Applications',
        subtopics: [
          { title: 'Machine Learning Concepts: Supervised and Unsupervised Learning', minutes: 55 },
          { title: 'Using Pre-Trained Models and Machine Learning APIs', minutes: 50 },
          { title: 'On-Device Machine Learning with LiteRT (TensorFlow Lite)', minutes: 45 },
        ],
      },
    ],
  },
  {
    weekIdx: 13,
    topics: [
      {
        title: 'The Internet of Things',
        subtopics: [
          { title: 'IoT Architecture: Devices, Gateways, and the Cloud', minutes: 50 },
          { title: 'Sensors, Microcontrollers, and IoT Protocols (MQTT and HTTP)', minutes: 55 },
          { title: 'Collecting and Visualizing IoT Data in an Application', minutes: 45 },
        ],
      },
      {
        title: 'Extended Reality and Blockchain',
        subtopics: [
          { title: 'Augmented and Virtual Reality Concepts and Use Cases', minutes: 50 },
          { title: 'Building Augmented Reality Experiences with ARCore', minutes: 50 },
          { title: 'Blockchain Fundamentals and Smart Contracts', minutes: 50 },
        ],
      },
    ],
  },
  {
    weekIdx: 14,
    topics: [
      {
        title: 'Ethical, Social, and Legal Issues of Emerging Technologies',
        subtopics: [
          { title: 'The Data Privacy Act of 2012 and Privacy by Design', minutes: 55 },
          { title: 'Algorithmic Bias, Fairness, and Transparency', minutes: 50 },
          { title: 'Environmental and Social Impact of Technology', minutes: 45 },
        ],
      },
      {
        title: 'Emerging Technology Integration',
        subtopics: [
          { title: 'Selecting an Emerging Technology for a Problem Domain', minutes: 50 },
          { title: 'Integrating a Machine Learning Model or IoT Data Feed into an Application', minutes: 55 },
          { title: 'Feasibility and Risk Assessment of Technology Adoption', minutes: 45 },
        ],
      },
    ],
  },
  {
    weekIdx: 15,
    topics: [
      {
        title: 'Emerging Technology Prototype Development',
        subtopics: [
          { title: 'Prototype Completion and Testing', minutes: 50 },
          { title: 'Documenting Architecture and Technology Decisions', minutes: 50 },
          { title: 'Measuring Prototype Performance and Limitations', minutes: 50 },
        ],
      },
      {
        title: 'Prototype Defense and Technology Trends',
        subtopics: [
          { title: 'Preparing a Technology Prototype Defense', minutes: 55 },
          { title: 'Communicating Impact and Compliance to Stakeholders', minutes: 50 },
          { title: 'Trends in Application Development and Lifelong Learning', minutes: 45 },
        ],
      },
    ],
  },
];

// iloIdx is 0..12 relative to the offering's 13 ILOs (null for formative)
const weeklyTlasAndAssessments = [
  {
    weekIdx: 0, period: 'p',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, is_orientation: true, name: 'UNC & CCS VMO Documentary Reading', desc: 'Students read the University of Nueva Caceres Student Handbook and CCS VMO materials to understand institutional core values and program outcomes.' },
      { phase: 'preclass', by: 'S', lab: false, is_orientation: false, name: 'Application Landscape Survey', desc: 'List five applications used daily and classify each as web, mobile, desktop, or embedded with its main technologies.' },
      { phase: 'inclass', by: 'T', lab: false, is_orientation: true, name: 'Course Orientation & Laboratory Policies Briefing', desc: 'Interactive lecture covering the syllabus, grading system, laboratory policies, project requirements, and the institutional AI usage policy.' },
      { phase: 'inclass', by: 'S', lab: true, is_orientation: false, name: 'Development Environment Setup Lab', desc: 'Guided laboratory installing a code editor, Node.js, Git, and the browser developer tools, then publishing a first repository to GitHub.' },
      { phase: 'postclass', by: 'S', lab: true, is_orientation: true, name: 'VMO and Responsible Developer Reflection', desc: 'Write a one-page reflection connecting UNC core values and the CCS VMO to responsible application development.' },
      { phase: 'postclass', by: 'S', lab: false, is_orientation: false, name: 'Data Privacy Act Primer Notes', desc: 'Summarize the key principles of the Data Privacy Act of 2012 that apply to applications that collect personal data.' },
    ],
    assessments: [
      { tlaIdx: 2, iloIdx: null, name: 'VMO & Course Policy Reflection Check', weight: '0', desc: 'Formative check of student understanding of course expectations, academic integrity rules, and VMO alignment.' },
      { tlaIdx: 3, iloIdx: null, name: 'Environment Setup Checklist', weight: '0', desc: 'Formative verification that each student has a working toolchain and a published GitHub repository.' },
      { tlaIdx: 5, iloIdx: null, name: 'Data Privacy Principles Check', weight: '0', desc: 'Formative check of the accuracy of the Data Privacy Act summary.' },
    ],
  },
  {
    weekIdx: 1, period: 'p',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'HTTP and Web Architecture Reading', desc: 'Read the MDN guides on HTTP, client-server architecture, and how the web works.' },
      { phase: 'preclass', by: 'S', lab: true, name: 'Browser Network Inspection Exercise', desc: 'Use the browser network panel to inspect the requests, status codes, and headers of a public web application.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Web Architecture and Modern JavaScript Lecture', desc: 'Lecture with live coding on the HTTP request-response cycle, SPA and MPA architectures, ES6+ features, promises, and async/await.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Asynchronous JavaScript and Fetch API Lab', desc: 'Students write JavaScript that fetches JSON from a public API and renders the results with proper error handling.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'API Data Display Mini-Project', desc: 'Build a small page that loads, filters, and displays data from a public REST API using async/await.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'SPA versus MPA Comparison Brief', desc: 'Write a brief comparing single-page and multi-page applications in terms of performance, SEO, and complexity.' },
    ],
    assessments: [
      { tlaIdx: 2, iloIdx: 1, name: 'Objective Type Quiz', weight: '20', desc: 'Covering web application architectures, the client-server model and HTTP, and the front-end component model.' },
      { tlaIdx: 3, iloIdx: null, name: 'Fetch API Lab Check', weight: '0', desc: 'Formative check of correct asynchronous code, error handling, and rendering.' },
      { tlaIdx: 5, iloIdx: null, name: 'Architecture Comparison Review', weight: '0', desc: 'Formative feedback on the accuracy of the SPA and MPA comparison.' },
    ],
  },
  {
    weekIdx: 2, period: 'p',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'Learning React Components and Hooks Study', desc: 'Read the chapters of Learning React on components, props, state, and hooks.' },
      { phase: 'preclass', by: 'S', lab: true, name: 'React Project Scaffolding', desc: 'Create a new React project with Vite and explore its folder structure and development server.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'React Components, State, and Effects Lecture', desc: 'Lecture with live coding on JSX, props, state, events, list rendering, composition, useEffect, and controlled forms.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Reusable React Components Lab', desc: 'Students build reusable, state-driven components that fetch and display data from a web API with a search form.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Component Library Extension', desc: 'Extend the lab application with new reusable components and refactor shared state into a parent component.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Component Hierarchy Diagram', desc: 'Draw the component hierarchy of the lab application showing props and state flow.' },
    ],
    assessments: [
      { tlaIdx: 3, iloIdx: 2, name: 'Objective Type Activity (React)', weight: '30', desc: 'Hands-on activity building reusable, state-driven React components that consume data from a web API.' },
      { tlaIdx: 2, iloIdx: null, name: 'State and Props Tracing Exercise', weight: '0', desc: 'Formative exercise predicting component output after state changes.' },
      { tlaIdx: 5, iloIdx: null, name: 'Component Hierarchy Review', weight: '0', desc: 'Formative check of component boundaries and data flow in the diagram.' },
    ],
  },
  {
    weekIdx: 3, period: 'p',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'Responsive Design and Accessibility Study', desc: 'Study the web.dev responsive design lessons and the basic WCAG requirements for web applications.' },
      { phase: 'preclass', by: 'S', lab: true, name: 'Application Problem Brief', desc: 'Write a brief describing the application problem, target users, and main screens of the proposed front end.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Routing, Responsive Layout, and Deployment Lecture', desc: 'Lecture on React Router, Flexbox and Grid layouts, accessible components, Vite builds, environment variables, and cloud hosting.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Front-End Application Proposal Studio', desc: 'Students build and present their responsive, component-based front-end proposal and explain its design and accessibility decisions.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Front-End Deployment to Cloud Hosting', desc: 'Deploy the front-end proposal to a cloud hosting service and submit the live link with the repository.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Peer Accessibility Review', desc: "Review a classmate's deployed front end using an accessibility checklist and suggest improvements." },
    ],
    assessments: [
      { tlaIdx: 3, iloIdx: 3, name: 'Front-End Application Proposal', weight: '50', desc: 'A responsive, component-based front end for a specified problem that follows web standards and accessibility guidelines.' },
      { tlaIdx: 2, iloIdx: null, name: 'Responsive Layout Exercise', weight: '0', desc: 'Formative exercise converting a fixed layout into a responsive Flexbox and Grid layout.' },
      { tlaIdx: 5, iloIdx: null, name: 'Accessibility Review Rubric', weight: '0', desc: 'Formative evaluation of the quality of peer accessibility findings.' },
    ],
  },
  {
    weekIdx: 4, period: 'm',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'Node.js and Express Chapter Study', desc: "Read Ethan Brown's chapters on Node.js, Express routing, and middleware." },
      { phase: 'preclass', by: 'S', lab: false, name: 'REST API Critique', desc: 'Examine a public REST API and evaluate its resource naming, status codes, and documentation.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Server-Side Development and REST Design Lecture', desc: 'Lecture with live coding on the Node.js event loop, Express routing and middleware, validation, REST principles, and OpenAPI documentation.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Express REST API Lab', desc: 'Students build a CRUD REST API in Express with validation middleware and consistent error responses.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'OpenAPI Documentation of the Lab API', desc: 'Write an OpenAPI description of the lab API and test each endpoint with an API client.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Event Loop Explanation Notes', desc: 'Explain in your own words how the Node.js event loop handles concurrent requests.' },
    ],
    assessments: [
      { tlaIdx: 2, iloIdx: 4, name: 'Objective Type Quiz (Back-End Development)', weight: '20', desc: 'Covering RESTful API design, server-side frameworks, data persistence options, and web security risks.' },
      { tlaIdx: 3, iloIdx: null, name: 'REST API Lab Check', weight: '0', desc: 'Formative check of route design, validation, and error responses.' },
      { tlaIdx: 4, iloIdx: null, name: 'OpenAPI Description Review', weight: '0', desc: 'Formative check that the documentation matches the implemented endpoints.' },
    ],
  },
  {
    weekIdx: 5, period: 'm',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'Data Persistence and Authentication Reading', desc: 'Read about relational and document databases, ORMs, password hashing, sessions, and JSON Web Tokens.' },
      { phase: 'preclass', by: 'S', lab: true, name: 'Database Schema Design for the Project', desc: 'Design the database schema of the full-stack project and prepare the initial migration.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Persistence, Authentication, and Authorization Lecture', desc: 'Lecture with demonstrations on ORMs, migrations, NoSQL trade-offs, password hashing, JWT authentication, and role-based access control.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Authenticated API Implementation Lab', desc: 'Students connect their API to a database and add registration, login, and role-protected endpoints.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'API Implementation Document Compilation', desc: 'Document the endpoints, data model, authentication flow, validation rules, and error handling of the API with test evidence.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'SQL versus NoSQL Decision Memo', desc: 'Write a memo recommending a relational or document database for a given scenario.' },
    ],
    assessments: [
      { tlaIdx: 3, iloIdx: 5, name: 'API Implementation Document', weight: '30', desc: 'Documentation of authenticated REST endpoints with validation, error handling, and database integration, with test evidence.' },
      { tlaIdx: 2, iloIdx: null, name: 'Authentication Flow Diagram Check', weight: '0', desc: 'Formative check of the login and token verification sequence.' },
      { tlaIdx: 5, iloIdx: null, name: 'Database Decision Memo Review', weight: '0', desc: 'Formative feedback on the reasoning behind the database choice.' },
    ],
  },
  {
    weekIdx: 6, period: 'm',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'OWASP Top 10 Study', desc: 'Study the OWASP Top 10 risks with emphasis on injection, broken access control, and security misconfiguration.' },
      { phase: 'preclass', by: 'S', lab: true, name: 'API Security Self-Audit', desc: 'Audit the project API against an OWASP-based checklist and list the issues found.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Web Security and Full-Stack Integration Lecture', desc: 'Lecture on preventing injection and XSS, HTTPS and CORS, and connecting a React front end to a secured API.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Front-End and API Integration Lab', desc: 'Students connect their React front end to the authenticated API with proper loading, error, and empty states.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Security Fixes Implementation', desc: 'Fix the vulnerabilities found in the self-audit and document each fix.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Secure Configuration Checklist', desc: 'Complete a checklist covering environment secrets, CORS settings, and HTTPS for the project.' },
    ],
    assessments: [
      { tlaIdx: 3, iloIdx: null, name: 'Integration Lab Check', weight: '0', desc: 'Formative check of API consumption, state handling, and token use in the front end.' },
      { tlaIdx: 2, iloIdx: null, name: 'Vulnerability Identification Exercise', weight: '0', desc: 'Formative exercise identifying OWASP risks in sample code.' },
      { tlaIdx: 4, iloIdx: null, name: 'Security Fix Verification', weight: '0', desc: 'Formative verification that reported vulnerabilities were resolved.' },
    ],
  },
  {
    weekIdx: 7, period: 'm',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'Docker and Cloud Deployment Guide Study', desc: 'Read the Docker getting-started guide and the deployment documentation of the chosen cloud platform.' },
      { phase: 'preclass', by: 'S', lab: true, name: 'Containerization of the Project', desc: 'Write a Dockerfile for the API and run the full-stack application locally in containers.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Testing and Deployment Briefing', desc: 'Briefing on automated API tests, container images, cloud deployment, and performance optimization before the presentation.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Midterm Full-Stack Application Presentation', desc: 'Students present and demonstrate their deployed full-stack application, explaining its architecture, security, and data design.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Post-Presentation Improvements', desc: 'Apply the panel feedback to the deployed application and update the repository documentation.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Full-Stack Development Retrospective', desc: 'Write a retrospective on the full-stack project covering what worked, challenges, and lessons learned.' },
    ],
    assessments: [
      { tlaIdx: 3, iloIdx: 6, name: 'Full-Stack Application Presentation', weight: '50', desc: 'Presentation and live demonstration of a deployed full-stack application that securely integrates the front end, API, and database.' },
      { tlaIdx: 2, iloIdx: null, name: 'Deployment Readiness Checklist', weight: '0', desc: 'Formative check of environment configuration, container build, and deployment steps.' },
      { tlaIdx: 4, iloIdx: null, name: 'Feedback Action Plan Review', weight: '0', desc: 'Formative review of the plan to address the presentation feedback.' },
    ],
  },
  {
    weekIdx: 8, period: 's',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'Mobile Development Approaches Reading', desc: 'Read about native, hybrid, and cross-platform development and the introductory chapters of Beginning Flutter.' },
      { phase: 'preclass', by: 'S', lab: true, name: 'Flutter SDK and Emulator Setup', desc: 'Install the Flutter SDK, configure an emulator, and run the starter application.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Mobile Approaches and Flutter Fundamentals Lecture', desc: 'Lecture with live coding on mobile platform architectures, design guidelines, Dart essentials, and the Flutter widget tree.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Flutter Layout Widgets Lab', desc: 'Students build responsive mobile screens using stateless and stateful widgets and layout widgets.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Mobile App Concept and Screen Mockups', desc: 'Define the mobile application concept and build the main screens as static Flutter layouts.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Material Design Guideline Comparison', desc: 'Compare a screen of the app against Material Design guidelines and note the changes needed.' },
    ],
    assessments: [
      { tlaIdx: 2, iloIdx: 7, name: 'Objective Type Quiz (Mobile Development)', weight: '20', desc: 'Covering mobile development approaches, the Flutter widget model, and mobile design guidelines.' },
      { tlaIdx: 3, iloIdx: null, name: 'Flutter Layout Lab Check', weight: '0', desc: 'Formative check of widget composition and responsiveness of the screens.' },
      { tlaIdx: 4, iloIdx: null, name: 'App Concept Review', weight: '0', desc: 'Formative feedback on the clarity and scope of the mobile app concept.' },
    ],
  },
  {
    weekIdx: 9, period: 's',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'Flutter Navigation and State Management Study', desc: 'Read the Flutter documentation on navigation, Provider state management, and local persistence.' },
      { phase: 'preclass', by: 'S', lab: true, name: 'Screen Flow Diagram', desc: 'Draw the navigation flow of the mobile app showing each screen and transition.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Navigation, State, and Local Storage Lecture', desc: 'Lecture with live coding on routing, Provider, form validation, shared preferences, SQLite, and offline-first design.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Stateful Mobile App Lab', desc: 'Students implement navigation, shared state with Provider, and local SQLite storage in their mobile app.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Offline Data Feature Implementation', desc: 'Add an offline-capable feature that saves and reloads user data from local storage.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'State Management Approach Comparison', desc: 'Compare Provider with another Flutter state management approach and justify the choice for the project.' },
    ],
    assessments: [
      { tlaIdx: 3, iloIdx: null, name: 'Stateful App Lab Check', weight: '0', desc: 'Formative check of navigation, state updates, and local data persistence.' },
      { tlaIdx: 2, iloIdx: null, name: 'State Flow Tracing Exercise', weight: '0', desc: 'Formative exercise tracing state changes across screens.' },
      { tlaIdx: 5, iloIdx: null, name: 'State Management Comparison Review', weight: '0', desc: 'Formative feedback on the justification of the chosen approach.' },
    ],
  },
  {
    weekIdx: 10, period: 's',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'Firebase Authentication and Firestore Study', desc: 'Read the Firebase documentation on authentication, Cloud Firestore, and Cloud Messaging.' },
      { phase: 'preclass', by: 'S', lab: true, name: 'Firebase Project Configuration', desc: 'Create a Firebase project and connect it to the Flutter app with the required configuration files.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Mobile Cloud Services and Device Features Lecture', desc: 'Lecture with demonstrations on Firebase authentication and Firestore, push notifications, HTTP and JSON in Dart, and device permissions.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Cloud-Connected Mobile App Lab', desc: 'Students add sign-in, cloud data synchronization, and one device feature such as the camera or location to their app.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Mobile Application Implementation Document', desc: 'Document the navigation, state management, local storage, and cloud services of the app with screenshots and code excerpts.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Permissions and Privacy Notice Draft', desc: 'Draft the in-app privacy notice and justify each device permission the app requests.' },
    ],
    assessments: [
      { tlaIdx: 4, iloIdx: 8, name: 'Mobile Application Implementation Document', weight: '30', desc: 'Documentation of navigation, state management, local storage, and cloud back-end services implemented in the Flutter app.' },
      { tlaIdx: 3, iloIdx: null, name: 'Cloud Sync Lab Check', weight: '0', desc: 'Formative check that data synchronizes correctly between devices.' },
      { tlaIdx: 5, iloIdx: null, name: 'Privacy Notice Review', weight: '0', desc: 'Formative check of permission justifications against the Data Privacy Act.' },
    ],
  },
  {
    weekIdx: 11, period: 's',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'Mobile Testing and Release Reading', desc: 'Read the Flutter documentation on testing, performance profiling, and building apps for release.' },
      { phase: 'preclass', by: 'S', lab: true, name: 'Widget Test Suite Preparation', desc: 'Write widget tests for the main screens of the app and run them locally.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Release Engineering and Demonstration Briefing', desc: 'Briefing on integration testing, app size optimization, signing and packaging, store guidelines, and demonstration expectations.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Semifinal Mobile Application Demonstration', desc: 'Students demonstrate their release-ready mobile app, showing cloud synchronization, device features, and test results.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Release Build and Store Listing Draft', desc: 'Produce a signed release build and draft the store listing with screenshots and a description.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'OWASP Mobile Risk Review', desc: 'Review the app against the OWASP Mobile Top 10 and record mitigations.' },
    ],
    assessments: [
      { tlaIdx: 3, iloIdx: 9, name: 'Mobile Application Demonstration', weight: '50', desc: 'Demonstration of a cross-platform mobile app that synchronizes data with a cloud back end and is packaged for release.' },
      { tlaIdx: 2, iloIdx: null, name: 'Release Checklist Check', weight: '0', desc: 'Formative check of signing, versioning, and packaging steps.' },
      { tlaIdx: 5, iloIdx: null, name: 'Mobile Risk Review Check', weight: '0', desc: 'Formative check of identified mobile risks and mitigations.' },
    ],
  },
  {
    weekIdx: 12, period: 'f',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'Cloud Computing and Machine Learning Reading', desc: "Read the NIST definition of cloud computing, Erl's chapters on cloud models, and the Machine Learning Crash Course introduction." },
      { phase: 'preclass', by: 'S', lab: true, name: 'Serverless Function Exercise', desc: 'Deploy a simple serverless function that returns JSON and call it from a test client.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Cloud Computing and Applied Machine Learning Lecture', desc: 'Lecture on service and deployment models, shared responsibility, serverless computing, supervised and unsupervised learning, and pre-trained models.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Machine Learning API Integration Lab', desc: 'Students call a pre-trained image or text classification model from a small application and display the predictions.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Emerging Technology Proposal Draft', desc: 'Draft a proposal for the final prototype describing the problem, chosen emerging technology, and expected impact.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Cloud Cost and Responsibility Analysis', desc: 'Analyze the cost and shared-responsibility implications of hosting the course projects in the cloud.' },
    ],
    assessments: [
      { tlaIdx: 2, iloIdx: 10, name: 'Objective Type Quiz (Emerging Technologies)', weight: '20', desc: 'Covering cloud computing models, machine learning, the Internet of Things, extended reality, and blockchain.' },
      { tlaIdx: 3, iloIdx: null, name: 'ML Integration Lab Check', weight: '0', desc: 'Formative check of model invocation and handling of predictions.' },
      { tlaIdx: 4, iloIdx: null, name: 'Prototype Proposal Review', weight: '0', desc: 'Formative feedback on the feasibility and scope of the prototype proposal.' },
    ],
  },
  {
    weekIdx: 13, period: 'f',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'IoT, Extended Reality, and Blockchain Reading', desc: 'Read the Azure IoT introduction, the MQTT overview, and the ARCore and Ethereum introductory guides.' },
      { phase: 'preclass', by: 'S', lab: true, name: 'IoT Sensor Data Simulation', desc: 'Simulate a sensor that publishes readings over MQTT and observe the messages with a client tool.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'IoT, Extended Reality, and Blockchain Lecture', desc: 'Lecture with demonstrations on IoT architecture and protocols, AR and VR use cases, ARCore, and blockchain smart contracts.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Emerging Technology Integration Lab', desc: 'Students integrate an ML model or an IoT data feed into their prototype and record the integration steps and results.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Emerging Technology Integration Report', desc: 'Write the integration report covering architecture, implementation, results, and the ethical and legal implications of the technology.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Technology Use-Case Matrix', desc: 'Map AR, VR, IoT, and blockchain to suitable use cases in local industries and public services.' },
    ],
    assessments: [
      { tlaIdx: 4, iloIdx: 11, name: 'Emerging Technology Integration Report', weight: '30', desc: 'Report on integrating an ML model or IoT data source into an application, including ethical and legal implications.' },
      { tlaIdx: 3, iloIdx: null, name: 'Integration Lab Progress Check', weight: '0', desc: 'Formative check of the working integration in the prototype.' },
      { tlaIdx: 5, iloIdx: null, name: 'Use-Case Matrix Review', weight: '0', desc: 'Formative feedback on the appropriateness of matched use cases.' },
    ],
  },
  {
    weekIdx: 14, period: 'f',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'Technology Ethics and Data Privacy Reading', desc: 'Read the UNESCO Recommendation on the Ethics of AI and the National Privacy Commission guidance on privacy by design.' },
      { phase: 'preclass', by: 'S', lab: true, name: 'Privacy Impact Assessment Draft', desc: 'Draft a privacy impact assessment for the prototype following the National Privacy Commission template.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Ethical, Social, and Legal Issues Seminar', desc: 'Seminar on the Data Privacy Act, algorithmic bias, transparency, social and environmental impact, and technology risk assessment.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Bias and Fairness Testing Workshop', desc: 'Students test their ML or data-driven feature for biased results across user groups and record findings.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Prototype Feature Completion Sprint', desc: 'Complete the remaining prototype features and apply the mitigations identified in the ethics review.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Feasibility and Risk Assessment Memo', desc: 'Write a memo assessing the technical, economic, and operational feasibility and risks of the prototype.' },
    ],
    assessments: [
      { tlaIdx: 3, iloIdx: null, name: 'Bias Testing Findings Review', weight: '0', desc: 'Formative evaluation of the bias test design and findings.' },
      { tlaIdx: 1, iloIdx: null, name: 'Privacy Impact Assessment Check', weight: '0', desc: 'Formative check of identified personal data flows, risks, and controls.' },
      { tlaIdx: 5, iloIdx: null, name: 'Feasibility Memo Review', weight: '0', desc: 'Formative feedback on the completeness of the feasibility and risk assessment.' },
    ],
  },
  {
    weekIdx: 15, period: 'f',
    tlas: [
      { phase: 'preclass', by: 'S', lab: false, name: 'Technology Defense Exemplar Review', desc: 'Review exemplar technology pitches and defenses to prepare the structure of the final presentation.' },
      { phase: 'preclass', by: 'S', lab: true, name: 'Prototype Freeze and Documentation Package', desc: 'Freeze the prototype release and finalize the architecture, technology decision, and compliance documentation.' },
      { phase: 'inclass', by: 'T', lab: false, name: 'Prototype Defense Briefing', desc: 'Briefing on defense expectations, presenting impact and compliance evidence, and current trends in application development.' },
      { phase: 'inclass', by: 'S', lab: true, name: 'Emerging Technology Prototype Presentation and Defense', desc: 'Students present and defend their emerging technology prototype, its feasibility, impact, and Data Privacy Act compliance.' },
      { phase: 'postclass', by: 'S', lab: true, name: 'Final Portfolio Submission', desc: 'Submit the final portfolio with the deployed web app, mobile app, prototype, and all reports.' },
      { phase: 'postclass', by: 'S', lab: false, name: 'Course Synthesis and Learning Plan Reflection', desc: 'Write a reflection on growth across CO1 to CO4 and a personal plan for keeping up with emerging technologies.' },
    ],
    assessments: [
      { tlaIdx: 3, iloIdx: 12, name: 'Emerging Technology Prototype Defense', weight: '50', desc: 'Defense of an application prototype integrating an emerging technology, covering feasibility, impact, and Data Privacy Act compliance.' },
      { tlaIdx: 2, iloIdx: null, name: 'Technology Trends Discussion Check', weight: '0', desc: 'Formative check of participation in the discussion of application development trends.' },
      { tlaIdx: 4, iloIdx: null, name: 'Portfolio Completeness Check', weight: '0', desc: 'Formative verification that all required deliverables are in the final portfolio.' },
    ],
  },
];

module.exports = {
  meta,
  description,
  courseOutcomes,
  poAlignments,
  iloTemplates,
  references,
  weeklyReferencePairs,
  weeklyCurriculum,
  weeklyTlasAndAssessments,
};
