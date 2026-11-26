export type CareerJobDetails = {
  _id: string;
  title: string;
  department?: string;
  location: string;
  employmentType: string;
  workMode?: string;
  experience?: string;
  compensation?: string;
  description: string;
  responsibilities?: string;
  requirements?: string;
  deadline?: string;
  createdAt?: string;
};

export type CareerJobStatus = 'open' | 'draft' | 'closed' | 'expired';
export type CareerJob = CareerJobDetails & { isOpen: boolean; status: CareerJobStatus; applicationCount: number };

export const careerApplicationStages = {
  new: 'New',
  shortlisted: 'Shortlisted',
  interview: 'Interview',
  hired: 'Hired',
  rejected: 'Rejected',
} as const;

export type CareerApplicationStatus = keyof typeof careerApplicationStages;

export type CareerApplication = {
  _id: string;
  name: string;
  email: string;
  phone: string;
  location?: string;
  experience?: string;
  note: string;
  status?: CareerApplicationStatus;
  resumeName: string;
  resumeSize?: number;
  createdAt: string;
};

export type CareerApplicationPage = {
  job: Pick<CareerJob, '_id' | 'title' | 'isOpen' | 'status' | 'department' | 'location' | 'deadline'>;
  applications: CareerApplication[];
  page: number;
  pageSize: number;
  total: number;
  totalApplications: number;
};
