use UniFlowDB
go

-- Insert User
insert into [User]
values
('dtanh','479d159679f2eccb','Doan Tuan Anh'),
('ncchuong','479d159679f2eccb','Nguyen Chanh Chuong'),
('hdhphat','479d159679f2eccb','Hoang Duc Hung Phat'),
('nmtam','479d159679f2eccb','Nguyen Minh Tam'),
('tthau','479d159679f2eccb','Tran Trung Hau');

-- Wait after the first project inserted
-- Insert sprint
insert into Sprint(name,start_date,end_date,project_id)
values
('Sprint 1','2026-11-17T00:00:00.000','2026-11-29T00:00:00.000',1),
('Sprint 2','2026-11-29T00:00:00.000','2026-12-10T00:00:00.000',1);

insert into Purpose
values
('Test 1',1),
('Test 2',1);
